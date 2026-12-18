import math
import shutil
import wave
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import select

from metups.config import Settings, get_settings
from metups.db.models import Meeting, MeetingParticipant, Segment, SpeakerCluster, User, VoiceProfile
from metups.errors import Forbidden, InvalidInput
from metups.pipeline.stages import IdentifyStage, StageContext, default_stages
from metups.providers import Providers, build_providers
from metups.providers.demo import DemoEmbedder
from metups.providers.fakes import FakeEmbedder
from metups.security.passwords import hash_password
from metups.services.meetings import create_meeting
from metups.services.voice import best_match, delete_voice, enroll, match_cluster

FIXTURES = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


def V(*xs: float) -> list[float]:
    return list(xs)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


# --- pencocokan ------------------------------------------------------------------------

def test_match_above_threshold_and_margin():
    assert match_cluster(V(1, 0), {7: V(1, 0.05), 8: V(0, 1)}) == 7


def test_match_none_below_threshold():
    assert match_cluster(V(1, 0), {7: V(0.3, 1)}) is None


def test_match_none_when_margin_too_small():
    assert match_cluster(V(1, 0), {7: V(1, 0.1), 8: V(1, 0.12)}) is None


def test_a_single_candidate_only_needs_the_threshold():
    assert match_cluster(V(1, 0), {7: V(1, 0.2)}) == 7


def test_threshold_and_margin_are_parameters():
    assert match_cluster(V(1, 0), {7: V(0.3, 1)}, threshold=0.2) == 7
    assert match_cluster(V(1, 0), {7: V(1, 0.1), 8: V(1, 0.12)}, margin=0.0) == 7  # 7 sedikit lebih mirip


def test_no_candidates_means_no_match():
    assert match_cluster(V(1, 0), {}) is None


def test_zero_vectors_never_match_and_never_crash():
    assert match_cluster(V(0, 0), {7: V(1, 0)}) is None
    assert match_cluster(V(1, 0), {7: V(0, 0)}) is None


def test_candidates_with_another_embedding_size_are_skipped():
    assert match_cluster(V(1, 0), {7: V(1, 0, 0), 8: V(1, 0.01)}) == 8


def test_best_match_reports_the_score():
    uid, score = best_match(V(1, 0), {7: V(1, 0)})
    assert uid == 7 and score == pytest.approx(1.0)


def test_opposite_voices_score_negative_and_do_not_match():
    assert match_cluster(V(1, 0), {7: V(-1, 0)}) is None


# --- enrollment -------------------------------------------------------------------------

def test_enroll_requires_consent(db, member):
    with pytest.raises(Forbidden):
        enroll(db, member, [V(1, 0)], consent=False)
    assert db.get(VoiceProfile, member.id) is None


def test_enroll_stores_a_unit_vector_with_consent_time(db, member):
    p = enroll(db, member, [V(3, 0), V(0, 4)], consent=True)
    assert math.isclose(math.hypot(*p.embedding), 1.0, rel_tol=1e-9)
    assert p.sample_count == 2 and p.consent_at is not None


def test_enroll_averages_unit_vectors_not_raw_ones(db, member):
    p = enroll(db, member, [V(10, 0), V(0, 1)], consent=True)  # panjang berbeda tak boleh memberi bobot berbeda
    assert p.embedding == pytest.approx([1 / math.sqrt(2), 1 / math.sqrt(2)])


def test_enrolling_again_replaces_the_profile(db, member):
    enroll(db, member, [V(1, 0)], consent=True)
    p = enroll(db, member, [V(0, 1), V(0, 1), V(0, 1)], consent=True)
    assert p.embedding == pytest.approx([0, 1]) and p.sample_count == 3
    assert len(list(db.scalars(select(VoiceProfile)))) == 1


@pytest.mark.parametrize("bad", [[], [V(0, 0)], [V(1, 0), V(1, 0, 0)]], ids=["empty", "zero vector", "mixed sizes"])
def test_enroll_rejects_unusable_samples(db, member, bad):
    with pytest.raises(InvalidInput):
        enroll(db, member, bad, consent=True)


def test_delete_voice_removes_the_row_physically(db, member):
    enroll(db, member, [V(1, 0)], consent=True)
    delete_voice(db, member)
    assert db.get(VoiceProfile, member.id) is None
    assert db.scalar(select(VoiceProfile.user_id)) is None


def test_delete_voice_without_a_profile_is_a_no_op(db, member):
    delete_voice(db, member)


# --- penyedia: embedder ------------------------------------------------------------------

def tone(path: Path, hz: float, seconds: float = 3.0) -> Path:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"".join(int(9000 * math.sin(2 * math.pi * hz * i / 16000)).to_bytes(2, "little", signed=True) for i in range(int(16000 * seconds))))
    return path


def cosine(a, b):
    return sum(x * y for x, y in zip(a, b, strict=True)) / (math.hypot(*a) * math.hypot(*b))


def test_demo_embedder_tells_apart_two_tones_and_recognises_the_same_one(tmp_path):
    e = DemoEmbedder()
    low, low2, high = tone(tmp_path / "a.wav", 220), tone(tmp_path / "b.wav", 220, 2.0), tone(tmp_path / "c.wav", 900)
    same = cosine(e.embed(low, 0, 3), e.embed(low2, 0, 2))
    other = cosine(e.embed(low, 0, 3), e.embed(high, 0, 3))
    assert same > 0.95 and other < 0.5


def test_demo_embedder_uses_only_the_requested_range(tmp_path):
    wav = tmp_path / "mix.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        part = lambda hz: b"".join(int(9000 * math.sin(2 * math.pi * hz * i / 16000)).to_bytes(2, "little", signed=True) for i in range(32000))
        w.writeframes(part(220) + part(900))
    e = DemoEmbedder()
    assert cosine(e.embed(wav, 0, 2), e.embed(wav, 2, 4)) < 0.5


def test_demo_providers_include_an_embedder():
    p = build_providers(Settings(_env_file=None, secret_key="x" * 32, providers_mode="demo"))
    assert hasattr(p.embedder, "embed")


# --- IdentifyStage -------------------------------------------------------------------------

@pytest.fixture
def scene(db, member, other_member, admin, data_dir):
    """Rapat dengan dua klaster, tiga anggota (member dan other_member peserta; admin bukan peserta)."""
    m = create_meeting(db, member, "Rapat suara", NOW, [other_member.id])
    c1 = SpeakerCluster(meeting_id=m.id, label="Pembicara 1")
    c2 = SpeakerCluster(meeting_id=m.id, label="Pembicara 2")
    db.add_all([c1, c2])
    db.flush()
    db.add_all(
        [
            Segment(meeting_id=m.id, cluster_id=c1.id, start_s=0, end_s=4, text="a"),
            Segment(meeting_id=m.id, cluster_id=c1.id, start_s=8, end_s=12, text="b"),
            Segment(meeting_id=m.id, cluster_id=c2.id, start_s=4, end_s=8, text="c"),
        ]
    )
    workdir = data_dir / "work" / str(m.id)
    workdir.mkdir(parents=True)
    shutil.copy(FIXTURES / "tiny.wav", workdir / "audio.wav")
    db.commit()
    return type("Scene", (), {"m": m, "c1": c1, "c2": c2, "workdir": workdir})


def run_identify(db, scene, table, *, providers=True):
    embedder = FakeEmbedder(table)
    ctx = StageContext(db=db, meeting=scene.m, workdir=scene.workdir, settings=get_settings(), providers=Providers(asr=None, diarizer=None, embedder=embedder) if providers else None)
    IdentifyStage().run(ctx)
    db.commit()
    return embedder


VOICE_A, VOICE_B, VOICE_C = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
# cluster 1 berbicara pada (0,4) dan (8,12), cluster 2 pada (4,8)
TABLE = {(0, 4): VOICE_A, (8, 12): VOICE_A, (4, 8): VOICE_B}


def test_identify_assigns_matching_participants_with_their_scores(db, scene, member, other_member):
    enroll(db, member, [VOICE_A], consent=True)
    enroll(db, other_member, [VOICE_B], consent=True)
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1), db.refresh(scene.c2)
    assert (scene.c1.user_id, scene.c2.user_id) == (member.id, other_member.id)
    assert scene.c1.match_score == pytest.approx(1.0) and scene.c2.match_score == pytest.approx(1.0)


def test_identify_only_considers_participants(db, scene, member, admin):
    enroll(db, admin, [VOICE_A], consent=True)  # cocok sempurna, tetapi bukan peserta rapat ini
    enroll(db, member, [V(0.2, 1, 0)], consent=True)
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1)
    assert scene.c1.user_id != admin.id and scene.c1.user_id is None


def test_identify_leaves_unmatched_clusters_unidentified(db, scene, member):
    enroll(db, member, [VOICE_C], consent=True)
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1), db.refresh(scene.c2)
    assert (scene.c1.user_id, scene.c2.user_id, scene.c1.match_score) == (None, None, None)


def test_identify_does_not_guess_between_two_close_voices(db, scene, member, other_member):
    enroll(db, member, [V(1, 0.10, 0)], consent=True)
    enroll(db, other_member, [V(1, 0.12, 0)], consent=True)
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1)
    assert scene.c1.user_id is None


def test_one_person_is_not_given_to_two_clusters_the_better_score_wins(db, scene, member):
    enroll(db, member, [VOICE_A], consent=True)
    run_identify(db, scene, {(0, 4): VOICE_A, (8, 12): VOICE_A, (4, 8): V(0.8, 0.6, 0)})  # cluster 2 mirip, tetapi kurang
    db.refresh(scene.c1), db.refresh(scene.c2)
    assert scene.c1.user_id == member.id and scene.c2.user_id is None


def test_identify_never_overwrites_a_manual_assignment(db, scene, member, other_member):
    scene.c1.user_id, scene.c1.match_score = other_member.id, None
    db.commit()
    enroll(db, member, [VOICE_A], consent=True)
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1)
    assert scene.c1.user_id == other_member.id


def test_identify_skips_all_work_when_nobody_enrolled(db, scene):
    embedder = run_identify(db, scene, TABLE)
    assert embedder.calls == []


def test_identify_ignores_profiles_of_another_embedding_size(db, scene, member):
    enroll(db, member, [V(1, 0)], consent=True)  # dimensi 2, embedder memberi dimensi 3
    run_identify(db, scene, TABLE)
    db.refresh(scene.c1)
    assert scene.c1.user_id is None


def test_identify_averages_a_clusters_segments(db, scene, member):
    enroll(db, member, [VOICE_A], consent=True)
    embedder = run_identify(db, scene, TABLE)
    assert {(0, 4), (8, 12)} <= set(embedder.calls)


def test_identify_caps_how_many_segments_it_embeds(db, scene, member):
    for i in range(40):
        db.add(Segment(meeting_id=scene.m.id, cluster_id=scene.c1.id, start_s=100 + i * 3, end_s=102.5 + i * 3, text="x"))
    db.commit()
    enroll(db, member, [VOICE_A], consent=True)
    table = {**TABLE, **{(100 + i * 3, 102.5 + i * 3): VOICE_A for i in range(40)}}
    embedder = run_identify(db, scene, table)
    assert len(embedder.calls) <= 15 + 1  # klaster 1 dibatasi, klaster 2 satu segmen


def test_identify_prefers_longer_segments_and_ignores_sub_second_blips(db, scene, member):
    db.add(Segment(meeting_id=scene.m.id, cluster_id=scene.c1.id, start_s=20, end_s=20.4, text="ya"))
    db.commit()
    enroll(db, member, [VOICE_A], consent=True)
    embedder = run_identify(db, scene, {**TABLE, (20, 20.4): VOICE_C})
    assert (20, 20.4) not in embedder.calls


def test_identify_runs_after_align_and_before_summarize():
    names = [s.name for s in default_stages()]
    assert names.index("align") < names.index("identify") < names.index("summarize")


def test_identify_without_providers_fails_clearly(db, scene, member):
    enroll(db, member, [VOICE_A], consent=True)
    with pytest.raises(RuntimeError, match="Penyedia"):
        run_identify(db, scene, TABLE, providers=False)


# --- API suara ------------------------------------------------------------------------------

def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def samples(c, n=3, consent="true", hz=220, **kw):
    files = [("files", (f"s{i}.wav", (FIXTURES / "tiny.wav").read_bytes(), "audio/wav")) for i in range(n)]
    return c.post("/api/voice/samples", data={"consent": consent}, files=files, headers=csrf_headers(c), **kw)


@pytest.fixture
def demo_mode(monkeypatch):
    monkeypatch.setenv("PROVIDERS_MODE", "demo")
    get_settings.cache_clear()


def test_voice_status_before_enrolment(client, member):
    r = as_user(client, member).get("/api/voice")
    assert r.status_code == 200 and r.json() == {"enrolled": False, "consent_at": None, "sample_count": 0}


def test_samples_without_consent_are_refused(client, member, demo_mode):
    c = as_user(client, member)
    assert samples(c, consent="false").status_code == 403
    assert c.get("/api/voice").json()["enrolled"] is False


def test_three_samples_with_consent_enrol_the_user(client, db, member, demo_mode):
    c = as_user(client, member)
    r = samples(c)
    assert r.status_code == 201 and r.json()["enrolled"] is True and r.json()["sample_count"] == 3
    assert "embedding" not in r.text
    assert c.get("/api/voice").json()["consent_at"] is not None
    assert db.get(VoiceProfile, member.id) is not None


def test_enrolment_shows_up_as_has_voice_in_the_directory(client, member, other_member, demo_mode):
    samples(as_user(client, other_member))
    rows = {r["id"]: r for r in as_user(client, member).get("/api/users").json()}
    assert rows[other_member.id]["has_voice"] is True and rows[member.id]["has_voice"] is False


@pytest.mark.parametrize("n", [0, 1, 2, 6])
def test_sample_count_must_be_three_to_five(client, member, demo_mode, n):
    assert samples(as_user(client, member), n=n).status_code == 422


def test_an_unplayable_sample_is_rejected(client, member, demo_mode):
    c = as_user(client, member)
    files = [("files", (f"s{i}.wav", b"bukan audio", "audio/wav")) for i in range(3)]
    assert c.post("/api/voice/samples", data={"consent": "true"}, files=files, headers=csrf_headers(c)).status_code == 422
    assert c.get("/api/voice").json()["enrolled"] is False


def test_delete_voice_forgets_the_user(client, db, member, demo_mode):
    c = as_user(client, member)
    samples(c)
    assert c.delete("/api/voice", headers=csrf_headers(c)).status_code == 204
    assert c.get("/api/voice").json()["enrolled"] is False and db.get(VoiceProfile, member.id) is None


def test_voice_endpoints_need_login_and_csrf(client, member, demo_mode):
    assert client.get("/api/voice").status_code == 401
    c = as_user(client, member)
    assert c.delete("/api/voice").status_code == 403
    assert c.post("/api/voice/samples", data={"consent": "true"}).status_code == 403


def test_real_providers_not_available_gives_a_clear_error_not_a_crash(client, member):
    r = samples(as_user(client, member))  # PROVIDERS_MODE bawaan: real
    assert r.status_code == 503 and "belum tersedia" in r.json()["detail"].lower()


# --- ganti nama klaster -----------------------------------------------------------------------

def patch_cluster(c, meeting, cluster, body):
    return c.patch(f"/api/meetings/{meeting.id}/clusters/{cluster.id}", json=body, headers=csrf_headers(c))


def test_admin_may_rename_any_cluster_even_without_being_a_participant(client, scene, admin, member):
    assert patch_cluster(as_user(client, admin), scene.m, scene.c1, {"user_id": member.id, "label": None}).status_code == 200


def test_a_non_participant_gets_404_when_renaming(client, db, scene, member):
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    c = as_user(client, outsider)
    assert patch_cluster(c, scene.m, scene.c1, {"user_id": member.id, "label": None}).status_code == 404


def test_assigning_a_participant_names_the_cluster_everywhere(client, db, scene, member, other_member):
    c = as_user(client, member)
    r = patch_cluster(c, scene.m, scene.c2, {"user_id": other_member.id, "label": None})
    assert r.status_code == 200
    detail = c.get(f"/api/meetings/{scene.m.id}").json()
    named = next(x for x in detail["clusters"] if x["id"] == scene.c2.id)
    assert named["user_id"] == other_member.id and named["user_name"] == other_member.name and named["match_score"] is None


def test_assigning_someone_who_is_not_a_participant_is_refused(client, admin, scene, member):
    c = as_user(client, member)
    assert patch_cluster(c, scene.m, scene.c1, {"user_id": admin.id, "label": None}).status_code == 422


def test_a_free_text_label_renames_an_unknown_speaker(client, scene, member):
    c = as_user(client, member)
    assert patch_cluster(c, scene.m, scene.c1, {"user_id": None, "label": "Budi dari vendor"}).status_code == 200
    assert next(x for x in c.get(f"/api/meetings/{scene.m.id}").json()["clusters"] if x["id"] == scene.c1.id)["label"] == "Budi dari vendor"


def test_clearing_both_resets_the_identification_but_keeps_the_label(client, db, scene, member, other_member):
    scene.c1.user_id, scene.c1.match_score = other_member.id, 0.8
    db.commit()
    c = as_user(client, member)
    assert patch_cluster(c, scene.m, scene.c1, {"user_id": None, "label": None}).status_code == 200
    db.refresh(scene.c1)
    assert (scene.c1.user_id, scene.c1.match_score, scene.c1.label) == (None, None, "Pembicara 1")


def test_label_length_is_limited(client, scene, member):
    assert patch_cluster(as_user(client, member), scene.m, scene.c1, {"user_id": None, "label": "x" * 81}).status_code == 422


def test_a_cluster_of_another_meeting_is_404(client, db, scene, member):
    other = create_meeting(db, member, "Lain", NOW, [])
    foreign = SpeakerCluster(meeting_id=other.id, label="Pembicara 1")
    db.add(foreign)
    db.commit()
    c = as_user(client, member)
    assert c.patch(f"/api/meetings/{scene.m.id}/clusters/{foreign.id}", json={"user_id": None, "label": "x"}, headers=csrf_headers(c)).status_code == 404


def test_renaming_never_touches_the_voice_profile(client, db, scene, member, other_member):
    enroll(db, other_member, [VOICE_B], consent=True)
    before = list(db.get(VoiceProfile, other_member.id).embedding)
    patch_cluster(as_user(client, member), scene.m, scene.c2, {"user_id": other_member.id, "label": None})
    db.expire_all()
    assert list(db.get(VoiceProfile, other_member.id).embedding) == before


def test_renaming_needs_csrf(client, scene, member):
    c = as_user(client, member)
    assert c.patch(f"/api/meetings/{scene.m.id}/clusters/{scene.c1.id}", json={"user_id": None, "label": "x"}).status_code == 403


# --- tanpa pengenal suara (mode nyata sebelum pyannote terpasang) -----------------------------------

def test_identify_without_a_voice_recogniser_leaves_the_clusters_alone_instead_of_failing_the_meeting(db, scene, member):
    enroll(db, member, [VOICE_A], consent=True)  # profil ada (mis. didaftarkan saat mode demo), pengenalnya tidak
    ctx = StageContext(db=db, meeting=scene.m, workdir=scene.workdir, settings=get_settings(), providers=Providers(asr=None, diarizer=None, embedder=None))
    IdentifyStage().run(ctx)
    db.refresh(scene.c1)
    assert scene.c1.user_id is None


def test_identify_with_lazy_real_providers_also_skips(db, scene, member):
    from metups.providers import LazyProviders

    enroll(db, member, [VOICE_A], consent=True)
    ctx = StageContext(db=db, meeting=scene.m, workdir=scene.workdir, settings=get_settings(), providers=LazyProviders(Settings(_env_file=None, secret_key="x" * 32, providers_mode="real")))
    IdentifyStage().run(ctx)
    db.refresh(scene.c1)
    assert scene.c1.user_id is None


def test_identify_survives_an_embedding_error_on_one_cluster_and_still_identifies_the_rest(db, scene, member):
    # Temuan review S11.1: satu galat embedder menggagalkan seluruh job sehingga rapat tak punya rekap sama sekali.
    enroll(db, member, [VOICE_A], consent=True)
    run_identify(db, scene, {(0, 4): VOICE_A, (8, 12): VOICE_A})  # klaster 2 (4,8) tak ada di tabel: embedder melempar KeyError
    db.refresh(scene.c1), db.refresh(scene.c2)
    assert (scene.c1.user_id, scene.c2.user_id) == (member.id, None)


def test_identify_does_not_embed_a_cluster_that_only_has_windows_too_short_to_be_a_voice(db, scene, member):
    c3 = SpeakerCluster(meeting_id=scene.m.id, label="Pembicara 3")
    db.add(c3)
    db.flush()
    db.add(Segment(meeting_id=scene.m.id, cluster_id=c3.id, start_s=20, end_s=20.3, text="ya"))
    db.commit()
    enroll(db, member, [VOICE_A], consent=True)
    embedder = run_identify(db, scene, TABLE)  # (20, 20.3) tak ada di tabel: memanggilnya akan melempar
    assert (20, 20.3) not in embedder.calls
