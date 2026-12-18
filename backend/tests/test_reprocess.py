"""S14.3: proses ulang rapat (bahasa baru, nama pembicara dipertahankan lewat tumpang tindih waktu)."""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import ActionItem, Job, Meeting, Segment, SpeakerCluster, Summary
from metups.pipeline.align import KeptSpeaker, carry_over_names
from metups.pipeline.stages import AlignStage, StageContext

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def reprocess(client, user, meeting_id, body=None, headers=True):
    c = as_user(client, user)
    return c.post(f"/api/meetings/{meeting_id}/reprocess", json=body if body is not None else {"language": "id", "keep_speakers": True}, headers=csrf_headers(c) if headers else {})


def with_audio(db, data_dir, owner, title="Rapat", **kw):
    m = make(db, owner, title, T0, texts=["a", "b", "c"], summary=recap, items=[("Kirim notulen", None, None, False, [0])], **kw)
    m.audio_path = f"audio/{m.id}/original.rec"
    m.audio_mime = "audio/webm"
    path = data_dir / m.audio_path
    path.parent.mkdir(parents=True)
    path.write_bytes(b"audio")
    db.flush()
    return m


# --- pemetaan nama (murni) ----------------------------------------------------------------------

def test_a_fresh_speaker_takes_the_name_of_the_old_one_it_overlaps_most():
    kept = [KeptSpeaker("Vincent", None, ((0.0, 10.0),)), KeptSpeaker("Rani", 7, ((20.0, 30.0),))]
    fresh = {"A": [(0.0, 4.0), (5.0, 9.0)], "B": [(21.0, 29.0)]}
    out = carry_over_names(kept, fresh)
    assert (out["A"].label, out["A"].user_id) == ("Vincent", None)
    assert (out["B"].label, out["B"].user_id) == ("Rani", 7)


def test_an_old_name_is_given_to_only_one_fresh_speaker_the_one_with_more_overlap():
    kept = [KeptSpeaker("Vincent", None, ((0.0, 20.0),))]
    fresh = {"kecil": [(0.0, 3.0)], "besar": [(5.0, 18.0)]}
    out = carry_over_names(kept, fresh)
    assert set(out) == {"besar"}


def test_a_weak_overlap_is_not_enough_to_inherit_a_name():
    kept = [KeptSpeaker("Vincent", None, ((0.0, 10.0),))]
    fresh = {"A": [(8.0, 18.0)]}  # hanya 2 dari 10 detik milik A yang tumpang tindih
    assert carry_over_names(kept, fresh) == {}


def test_no_old_names_or_no_fresh_speakers_give_nothing():
    assert carry_over_names([], {"A": [(0.0, 5.0)]}) == {}
    assert carry_over_names([KeptSpeaker("X", None, ((0.0, 5.0),))], {}) == {}


# --- tahap align -------------------------------------------------------------------------------

def run_align(db, meeting, workdir: Path, asr, turns, keep=None):
    workdir.mkdir(parents=True, exist_ok=True)
    (workdir / "asr.json").write_text(json.dumps(asr))
    (workdir / "turns.json").write_text(json.dumps(turns))
    if keep is not None:
        (workdir / "keep.json").write_text(json.dumps(keep))
    AlignStage().run(StageContext(db=db, meeting=meeting, workdir=workdir, settings=get_settings()))
    db.flush()
    return {c.label: c for c in db.scalars(select(SpeakerCluster).where(SpeakerCluster.meeting_id == meeting.id))}


ASR = [{"start_s": 0, "end_s": 4, "text": "satu"}, {"start_s": 22, "end_s": 28, "text": "dua"}]
TURNS = [{"start_s": 0, "end_s": 5, "speaker": "S1"}, {"start_s": 20, "end_s": 30, "speaker": "S2"}]


def test_align_applies_the_kept_names_and_leaves_unmatched_speakers_numbered(db, member, other_member, data_dir):
    m = make(db, member, "Rapat", T0, participants=[other_member])
    keep = [{"label": "Vincent", "user_id": None, "spans": [[0, 5]]}]
    clusters = run_align(db, m, data_dir / "work" / str(m.id), ASR, TURNS, keep)
    assert set(clusters) == {"Vincent", "Pembicara 2"}  # S2 tak mirip siapa pun: tetap bernomor, tanpa nama


def test_align_restores_a_person_only_while_they_are_still_a_participant(db, member, other_member, data_dir):
    m = make(db, member, "Rapat", T0, participants=[other_member])
    keep = [
        {"label": "Pembicara 1", "user_id": other_member.id, "spans": [[0, 5]]},
        {"label": "Dulu peserta", "user_id": 999_999, "spans": [[20, 30]]},  # sudah bukan peserta rapat ini
    ]
    clusters = run_align(db, m, data_dir / "work" / str(m.id), ASR, TURNS, keep)
    assert clusters["Pembicara 1"].user_id == other_member.id
    assert clusters["Dulu peserta"].user_id is None  # label tetap, identitas dilepas
    assert clusters["Pembicara 1"].match_score is None


def test_without_a_keep_file_align_numbers_everyone_as_before(db, member, data_dir):
    m = make(db, member, "Rapat", T0)
    clusters = run_align(db, m, data_dir / "work" / str(m.id), ASR, TURNS)
    assert set(clusters) == {"Pembicara 1", "Pembicara 2"}


def test_align_drops_the_old_recap_and_tasks_because_their_citations_point_at_segments_that_are_replaced(db, member, data_dir):
    m = make(db, member, "Rapat", T0, texts=["a", "b"], summary=recap, items=[("Kirim notulen", None, None, False, [0])])
    old_ids = {s.id for s in db.scalars(select(Segment).where(Segment.meeting_id == m.id))}
    run_align(db, m, data_dir / "work" / str(m.id), ASR, TURNS)
    assert db.scalar(select(Summary).where(Summary.meeting_id == m.id)) is None
    assert db.scalar(select(ActionItem).where(ActionItem.meeting_id == m.id)) is None
    assert old_ids.isdisjoint({s.id for s in db.scalars(select(Segment).where(Segment.meeting_id == m.id))})


# --- API ----------------------------------------------------------------------------------------

def test_reprocess_queues_a_full_job_with_the_chosen_language_and_keeps_the_old_result_until_the_worker_replaces_it(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    m.language = "id"
    db.flush()
    r = reprocess(client, member, m.id, {"language": "en", "keep_speakers": False})
    assert r.status_code == 202 and r.json()["status"] == "queued"
    db.expire_all()
    m = db.get(Meeting, m.id)
    assert (m.status, m.language) == ("queued", "en")
    job = db.scalar(select(Job).where(Job.meeting_id == m.id))
    assert (job.state, job.kind, job.stage) == ("queued", "process", None)
    assert db.scalar(select(Segment).where(Segment.meeting_id == m.id)) is not None  # transkrip lama masih ada


def test_null_language_means_auto_detect(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    m.language = "id"
    db.flush()
    assert reprocess(client, member, m.id, {"language": None, "keep_speakers": True}).status_code == 202
    db.expire_all()
    assert db.get(Meeting, m.id).language is None


@pytest.mark.parametrize("language", ["indonesia", "", "ID", "i", "12", "ms", "fr", "jw"])  # hanya id atau en; "ms" dan "jw" sering salah tebak Whisper
def test_a_malformed_language_code_is_refused(client, db, member, data_dir, language):
    m = with_audio(db, data_dir, member)
    assert reprocess(client, member, m.id, {"language": language, "keep_speakers": True}).status_code == 422


def test_keep_speakers_writes_only_the_informative_clusters_with_their_time_spans(client, db, member, other_member, data_dir):
    m = with_audio(db, data_dir, member, participants=[other_member])
    db.add_all([SpeakerCluster(meeting_id=m.id, label="Vincent"), SpeakerCluster(meeting_id=m.id, label="Pembicara 3")])
    db.flush()
    labelled = db.scalar(select(SpeakerCluster).where(SpeakerCluster.label == "Vincent"))
    db.add(Segment(meeting_id=m.id, cluster_id=labelled.id, start_s=40, end_s=45, text="dari Vincent"))
    db.flush()
    assert reprocess(client, member, m.id).status_code == 202
    keep = json.loads((data_dir / "work" / str(m.id) / "keep.json").read_text())
    by_label = {k["label"]: k for k in keep}
    assert set(by_label) == {"Pembicara 1", "Vincent"}  # "Pembicara 1" milik member (user_id terisi); "Pembicara 3" tanpa informasi
    assert by_label["Vincent"]["spans"] == [[40.0, 45.0]] and by_label["Pembicara 1"]["user_id"] == member.id


def test_without_keep_speakers_no_keep_file_is_left_and_stale_work_files_are_cleared(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    work = data_dir / "work" / str(m.id)
    work.mkdir(parents=True)
    (work / "asr.json").write_text("[]")
    (work / "keep.json").write_text("[]")
    assert reprocess(client, member, m.id, {"language": "id", "keep_speakers": False}).status_code == 202
    assert not (work / "asr.json").exists() and not (work / "keep.json").exists()


@pytest.mark.parametrize("status", ["uploading", "queued", "processing"])
def test_only_finished_or_failed_meetings_can_be_reprocessed(client, db, member, data_dir, status):
    m = with_audio(db, data_dir, member)
    m.status = status
    db.flush()
    assert reprocess(client, member, m.id).status_code == 409


def test_a_failed_meeting_can_be_reprocessed(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    m.status = "failed"
    db.flush()
    assert reprocess(client, member, m.id).status_code == 202


def test_audio_removed_by_retention_gives_gone_with_a_clear_message(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    m.audio_deleted_at = T0
    db.flush()
    r = reprocess(client, member, m.id)
    assert r.status_code == 410 and "retensi" in r.json()["detail"]


def test_a_missing_audio_file_is_not_found_and_changes_nothing(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    (data_dir / m.audio_path).unlink()
    assert reprocess(client, member, m.id).status_code == 404
    db.expire_all()
    assert db.get(Meeting, m.id).status == "done"


def test_an_active_job_blocks_reprocessing(client, db, member, data_dir):
    m = with_audio(db, data_dir, member)
    db.add(Job(meeting_id=m.id, kind="summarize", state="running"))
    db.flush()
    assert reprocess(client, member, m.id).status_code == 409


def test_only_the_creator_or_an_admin_may_reprocess(client, db, member, other_member, admin, data_dir):
    m = with_audio(db, data_dir, member, participants=[other_member])
    assert reprocess(client, other_member, m.id).status_code == 403
    assert reprocess(client, admin, m.id).status_code == 202


def test_an_invisible_meeting_is_not_found_and_csrf_is_required(client, db, member, other_member, data_dir):
    m = with_audio(db, data_dir, member)
    assert reprocess(client, other_member, m.id).status_code == 404
    assert reprocess(client, member, m.id, headers=False).status_code == 403
