import json
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import func, select

from metups.config import get_settings
from metups.db.models import ActionItem, Segment, SpeakerCluster, Summary, User
from metups.errors import LLMUnavailable
from metups.pipeline.jobs import enqueue, run_job
from metups.pipeline.stages import StageContext, SummarizeStage, default_stages
from metups.providers import Providers
from metups.providers.demo import DemoLLM
from metups.providers.fakes import FakeLLM
from metups.security.passwords import hash_password
from metups.services import summary as summary_mod
from metups.services.meetings import create_meeting
from metups.services.summary import (
    MeetingSummary,
    SegmentView,
    SummaryInvalid,
    build_prompt,
    match_owner,
    summarize_meeting,
    validate_summary,
)

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # Senin 14-12-2026 10:00 WIB


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def raw(**over) -> dict:
    base = {"ringkasan": "Rapat membahas rilis.", "topik": [], "keputusan": [], "action_items": [], "pertanyaan_terbuka": []}
    return {**base, **over}


def pt(teks, ids):
    return {"teks": teks, "segment_ids": ids}


# --- validate_summary ---------------------------------------------------------------------

def test_points_without_valid_segment_ids_dropped():
    s = validate_summary(raw(keputusan=[pt("a", [1]), pt("b", [999]), pt("c", [])]), {1, 2})
    assert [p.teks for p in s.keputusan] == ["a"] and s.dibuang == 2


def test_partially_valid_sources_are_kept_but_filtered_to_the_valid_ones():
    s = validate_summary(raw(keputusan=[pt("a", [1, 999, 2])]), {1, 2})
    assert s.keputusan[0].segment_ids == [1, 2]


def test_action_items_and_open_questions_follow_the_same_rule():
    s = validate_summary(
        raw(
            action_items=[{"teks": "ok", "pic": "Rani", "tenggat": "2026-12-18", "segment_ids": [1]}, {"teks": "x", "pic": None, "tenggat": None, "segment_ids": [42]}],
            pertanyaan_terbuka=[pt("apa?", [2]), pt("tanpa sumber", [])],
        ),
        {1, 2},
    )
    assert [a.teks for a in s.action_items] == ["ok"] and [q.teks for q in s.pertanyaan_terbuka] == ["apa?"] and s.dibuang == 2


def test_summary_text_is_kept_and_missing_sections_default_to_empty():
    s = validate_summary({"ringkasan": "Singkat."}, {1})
    assert s.ringkasan == "Singkat." and (s.topik, s.keputusan, s.action_items, s.pertanyaan_terbuka) == ([], [], [], [])


def test_topics_with_inverted_or_negative_times_are_dropped_and_unknown_keys_ignored():
    s = validate_summary(raw(topik=[{"judul": "A", "mulai_s": 0, "akhir_s": 60}, {"judul": "B", "mulai_s": 90, "akhir_s": 10}], aneh="x"), {1})
    assert [t.judul for t in s.topik] == ["A"]


@pytest.mark.parametrize("bad", [None, [], "teks", {"ringkasan": 5}, {"keputusan": "bukan daftar"}])
def test_structurally_wrong_output_is_rejected(bad):
    with pytest.raises(SummaryInvalid):
        validate_summary(bad, {1})


# --- match_owner --------------------------------------------------------------------------------

def U(id_, name):
    return User(id=id_, email=f"{id_}@x.test", name=name, password_hash="x", role="member")


def test_match_owner_ambiguous_returns_none():
    assert match_owner("Budi", [U(1, "Budi Santoso"), U(2, "Budi Hartono")]) is None


def test_match_owner_first_name_unique():
    assert match_owner("Rani", [U(1, "Rani Wulandari"), U(2, "Dimas Pratama")]) == 1


def test_match_owner_full_name_beats_ambiguous_first_name():
    assert match_owner("Budi Hartono", [U(1, "Budi Santoso"), U(2, "Budi Hartono")]) == 2


@pytest.mark.parametrize("name", ["  rani ", "RANI", "Rani."])
def test_match_owner_ignores_case_spaces_and_punctuation(name):
    assert match_owner(name, [U(1, "Rani Wulandari")]) == 1


@pytest.mark.parametrize("name", [None, "", "  ", "Joko dari vendor", "Ran"])
def test_match_owner_unknown_or_empty_is_none(name):
    assert match_owner(name, [U(1, "Rani Wulandari")]) is None


# --- build_prompt -------------------------------------------------------------------------------

def test_prompt_lines_carry_segment_id_time_and_speaker_name():
    segs = [SegmentView(12, 1902, 1910, "Dimas Pratama", "Setuju kita rilis"), SegmentView(13, 1910, 1915, "Pembicara ?", "ya")]
    msgs = build_prompt(segs, ["Rani Wulandari", "Dimas Pratama"], datetime(2026, 12, 14, 10, 0, tzinfo=UTC))
    text = "\n".join(m["content"] for m in msgs)
    assert "[S12 31:42 Dimas Pratama] Setuju kita rilis" in text and "[S13 31:50 Pembicara ?] ya" in text
    assert "Rani Wulandari, Dimas Pratama" in text and "Senin, 14-12-2026" in text


def test_prompt_demands_json_only_indonesian_and_grounded_claims():
    msgs = build_prompt([SegmentView(1, 0, 1, "A", "x")], ["A"], NOW)
    system = msgs[0]["content"]
    assert msgs[0]["role"] == "system" and msgs[-1]["role"] == "user"
    for needle in ("JSON", "bahasa Indonesia", "segment_ids", "ringkasan", "keputusan", "action_items", "pertanyaan_terbuka", "tenggat"):
        assert needle in system


# --- summarize_meeting -------------------------------------------------------------------------

@pytest.fixture
def meeting(db, member, other_member):
    m = create_meeting(db, member, "Sinkron mingguan", NOW, [other_member.id])
    c1 = SpeakerCluster(meeting_id=m.id, label="Pembicara 1", user_id=member.id)
    c2 = SpeakerCluster(meeting_id=m.id, label="Pembicara 2")
    db.add_all([c1, c2])
    db.flush()
    segs = [
        Segment(meeting_id=m.id, cluster_id=c1.id, start_s=0, end_s=5, text="Kita rilis hari Jumat."),
        Segment(meeting_id=m.id, cluster_id=c2.id, start_s=5, end_s=10, text="Member siapkan catatan rilis sebelum Jumat."),
        Segment(meeting_id=m.id, cluster_id=None, start_s=10, end_s=15, text="Apakah server uji cukup?"),
    ]
    db.add_all(segs)
    m.status = "done"
    db.commit()
    m.seg_ids = [s.id for s in segs]
    return m


def valid_json(m, **over):
    a, b, c = m.seg_ids
    body = {
        "ringkasan": "Rapat memutuskan rilis hari Jumat.",
        "topik": [{"judul": "Rilis", "mulai_s": 0, "akhir_s": 10}],
        "keputusan": [{"teks": "Rilis hari Jumat", "segment_ids": [a]}],
        "action_items": [{"teks": "Siapkan catatan rilis", "pic": "Member", "tenggat": "2026-12-18", "segment_ids": [b]}],
        "pertanyaan_terbuka": [{"teks": "Apakah server uji cukup?", "segment_ids": [c]}],
        **over,
    }
    return json.dumps(body)


def count(db, model, **where):
    return db.scalar(select(func.count()).select_from(model).filter_by(**where))


def test_invalid_json_retried_twice_then_failed(db, meeting):
    llm = FakeLLM(["bukan json"])
    with pytest.raises(SummaryInvalid):
        summarize_meeting(db, llm, meeting.id)
    assert llm.calls == 3 and count(db, Summary) == 0


def test_invalid_then_valid_succeeds_and_the_retry_names_the_problem(db, meeting):
    llm = FakeLLM(["{", valid_json(meeting)])
    assert summarize_meeting(db, llm, meeting.id).version == 1
    retry_prompt = llm.requests[1]["messages"][-1]["content"]
    assert "tidak valid" in retry_prompt.lower() and "JSON" in retry_prompt
    assert llm.requests[1]["messages"][-2]["role"] == "assistant"  # keluaran buruk ikut dikirim agar bisa diperbaiki


def test_every_call_asks_for_json_mode(db, meeting):
    llm = FakeLLM([valid_json(meeting)])
    summarize_meeting(db, llm, meeting.id)
    assert all(r["json_mode"] for r in llm.requests)


def test_fenced_json_is_accepted(db, meeting):
    llm = FakeLLM(["```json\n" + valid_json(meeting) + "\n```"])
    assert summarize_meeting(db, llm, meeting.id).json["ringkasan"]


def test_unsourced_claims_never_reach_the_database(db, meeting):
    bad = valid_json(meeting, keputusan=[{"teks": "karangan", "segment_ids": [999999]}])
    s = summarize_meeting(db, FakeLLM([bad]), meeting.id)
    assert s.json["keputusan"] == [] and s.json["dibuang"] == 1


def test_empty_transcript_gives_empty_summary_without_llm_call(db, member):
    m = create_meeting(db, member, "Sunyi", NOW, [])
    llm = FakeLLM(["tak dipakai"])
    s = summarize_meeting(db, llm, m.id)
    assert s.json["keputusan"] == [] and s.json["action_items"] == [] and llm.calls == 0


def test_each_run_adds_a_version_and_keeps_the_old_one(db, meeting):
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    assert summarize_meeting(db, FakeLLM([valid_json(meeting, ringkasan="Baru.")]), meeting.id).version == 2
    assert count(db, Summary, meeting_id=meeting.id) == 2


def test_llm_unavailable_propagates_without_json_retries(db, meeting):
    llm = FakeLLM([LLMUnavailable("mati")])
    with pytest.raises(LLMUnavailable):
        summarize_meeting(db, llm, meeting.id)
    assert llm.calls == 1


def test_long_transcript_uses_map_reduce(db, meeting, monkeypatch):
    monkeypatch.setattr(summary_mod, "SINGLE_CALL_TOKENS", 20)
    monkeypatch.setattr(summary_mod, "CHUNK_TOKENS", 20)
    a, b, c = meeting.seg_ids
    parts = [
        json.dumps(raw(ringkasan="Bagian 1.", keputusan=[pt("Rilis hari Jumat", [a])])),
        json.dumps(raw(ringkasan="Bagian 2.", keputusan=[pt("rilis hari jumat", [b]), pt("Tambah server", [b])])),
        json.dumps(raw(ringkasan="Bagian 3.", pertanyaan_terbuka=[pt("Apakah server uji cukup?", [c])])),
        json.dumps({"ringkasan": "Gabungan semua bagian."}),
    ]
    llm = FakeLLM(parts)
    s = summarize_meeting(db, llm, meeting.id)
    assert llm.calls > 1 and s.json["ringkasan"] == "Gabungan semua bagian."
    assert [k["teks"] for k in s.json["keputusan"]] == ["Rilis hari Jumat", "Tambah server"]  # duplikat (tak peka huruf) dibuang
    assert [q["teks"] for q in s.json["pertanyaan_terbuka"]] == ["Apakah server uji cukup?"]
    assert "bagian" in llm.requests[0]["messages"][0]["content"].lower()


def test_map_reduce_still_succeeds_if_only_the_final_merge_fails(db, meeting, monkeypatch):
    monkeypatch.setattr(summary_mod, "SINGLE_CALL_TOKENS", 20)
    monkeypatch.setattr(summary_mod, "CHUNK_TOKENS", 20)
    part = json.dumps(raw(ringkasan="Bagian."))
    s = summarize_meeting(db, FakeLLM([part, part, part, "rusak"]), meeting.id)
    assert s.json["ringkasan"].startswith("Bagian.")


# --- tindak lanjut -----------------------------------------------------------------------------------

def test_action_items_are_stored_with_owner_match_label_and_due_date(db, meeting, member):
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    item = db.scalar(select(ActionItem).where(ActionItem.meeting_id == meeting.id))
    assert (item.text, item.owner_user_id, item.owner_label, item.due_date, item.done) == ("Siapkan catatan rilis", member.id, "Member", date(2026, 12, 18), False)
    assert item.source_segment_ids == [meeting.seg_ids[1]]


@pytest.mark.parametrize("due", ["besok", "2026-13-45", "", None])
def test_unparseable_due_dates_become_none_not_errors(db, meeting, due):
    body = valid_json(meeting, action_items=[{"teks": "T", "pic": None, "tenggat": due, "segment_ids": [meeting.seg_ids[0]]}])
    summarize_meeting(db, FakeLLM([body]), meeting.id)
    assert db.scalar(select(ActionItem.due_date).where(ActionItem.meeting_id == meeting.id)) is None


def test_an_ambiguous_or_unknown_pic_leaves_owner_empty_but_keeps_the_name(db, meeting):
    body = valid_json(meeting, action_items=[{"teks": "T", "pic": "Joko dari vendor", "tenggat": None, "segment_ids": [meeting.seg_ids[0]]}])
    summarize_meeting(db, FakeLLM([body]), meeting.id)
    item = db.scalar(select(ActionItem).where(ActionItem.meeting_id == meeting.id))
    assert item.owner_user_id is None and item.owner_label == "Joko dari vendor"


def test_regenerating_keeps_the_done_state_of_unchanged_tasks(db, meeting):
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    db.scalar(select(ActionItem).where(ActionItem.meeting_id == meeting.id)).done = True
    db.commit()
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    items = list(db.scalars(select(ActionItem).where(ActionItem.meeting_id == meeting.id)))
    assert len(items) == 1 and items[0].done is True


def test_regenerating_replaces_old_tasks_instead_of_piling_up(db, meeting):
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    other = valid_json(meeting, action_items=[{"teks": "Tugas lain", "pic": None, "tenggat": None, "segment_ids": [meeting.seg_ids[0]]}])
    summarize_meeting(db, FakeLLM([other]), meeting.id)
    assert [i.text for i in db.scalars(select(ActionItem).where(ActionItem.meeting_id == meeting.id))] == ["Tugas lain"]


# --- tahap pipeline -----------------------------------------------------------------------------------

def stage_job(db, meeting):
    job = enqueue(db, meeting.id, kind="summarize")
    db.commit()
    return job


def test_summarize_is_the_last_default_stage_with_two_attempts():
    stages = default_stages()
    assert stages[-1].name == "summarize" and stages[-1].max_attempts == 2


def test_llm_down_marks_job_failed_but_keeps_transcript(db, meeting):
    job = stage_job(db, meeting)
    run_job(db, job, [SummarizeStage()], providers=Providers(asr=None, diarizer=None, llm=FakeLLM([LLMUnavailable("Server LLM tidak terjangkau.")])))
    assert job.state == "failed" and job.attempts == 2 and "tidak terjangkau" in job.error and meeting.status == "failed"
    assert count(db, Segment, meeting_id=meeting.id) == 3 and count(db, Summary) == 0


def test_without_any_llm_configured_the_job_fails_with_an_actionable_message(db, meeting):
    job = stage_job(db, meeting)
    run_job(db, job, [SummarizeStage()], providers=Providers(asr=None, diarizer=None))
    assert job.state == "failed" and "Pengaturan" in job.error


def test_stage_summarizes_with_the_injected_llm(db, meeting):
    job = stage_job(db, meeting)
    run_job(db, job, [SummarizeStage()], providers=Providers(asr=None, diarizer=None, llm=FakeLLM([valid_json(meeting)])))
    assert job.state == "done" and count(db, Summary, meeting_id=meeting.id) == 1


def test_demo_llm_produces_a_valid_grounded_summary(db, meeting):
    s = summarize_meeting(db, DemoLLM(), meeting.id)
    assert s.json["keputusan"] and "(demo)" in s.json["ringkasan"]
    assert set(s.json["keputusan"][0]["segment_ids"]) <= set(meeting.seg_ids) and s.json["dibuang"] == 0


# --- API ---------------------------------------------------------------------------------------------

def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


@pytest.fixture
def with_summary(db, meeting):
    summarize_meeting(db, FakeLLM([valid_json(meeting)]), meeting.id)
    db.commit()
    return meeting


def test_meeting_detail_includes_segments_clusters_summary(client, member, with_summary):
    d = as_user(client, member).get(f"/api/meetings/{with_summary.id}").json()
    assert d["segments"] and d["clusters"] and d["summary"] and "action_items" in d
    assert d["summary"]["version"] == 1 and d["summary"]["edited"] is False and d["summary"]["content"]["ringkasan"]
    assert d["action_items"][0]["text"] == "Siapkan catatan rilis" and d["action_items"][0]["owner_name"] == "Member"


def test_meeting_detail_summary_null_while_processing(client, db, member):
    m = create_meeting(db, member, "Belum", NOW, [])
    assert as_user(client, member).get(f"/api/meetings/{m.id}").json()["summary"] is None


def test_edit_creates_new_version(client, db, member, with_summary):
    a = with_summary.seg_ids[0]
    c = as_user(client, member)
    body = {"ringkasan": "Disunting.", "topik": [], "keputusan": [{"teks": "Rilis Jumat", "segment_ids": [a]}], "action_items": [], "pertanyaan_terbuka": []}
    r = c.patch(f"/api/meetings/{with_summary.id}/summary", json=body, headers=csrf_headers(c))
    assert r.status_code == 200 and r.json()["version"] == 2 and r.json()["edited"] is True
    latest = db.scalar(select(Summary).where(Summary.meeting_id == with_summary.id).order_by(Summary.version.desc()))
    assert latest.version == 2 and latest.edited_by == member.id
    assert count(db, ActionItem, meeting_id=with_summary.id) == 0  # tugas mengikuti rekap terbaru


def test_a_manual_point_without_a_source_is_allowed_but_an_unknown_source_is_not(client, member, with_summary):
    c = as_user(client, member)
    base = {"ringkasan": "x", "topik": [], "action_items": [], "pertanyaan_terbuka": []}
    ok = c.patch(f"/api/meetings/{with_summary.id}/summary", json={**base, "keputusan": [{"teks": "catatan saya", "segment_ids": []}]}, headers=csrf_headers(c))
    bad = c.patch(f"/api/meetings/{with_summary.id}/summary", json={**base, "keputusan": [{"teks": "x", "segment_ids": [999999]}]}, headers=csrf_headers(c))
    assert ok.status_code == 200 and bad.status_code == 422


def test_edit_by_non_participant_is_404_and_needs_csrf(client, db, with_summary, member):
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    body = {"ringkasan": "x", "topik": [], "keputusan": [], "action_items": [], "pertanyaan_terbuka": []}
    c = as_user(client, outsider)
    assert c.patch(f"/api/meetings/{with_summary.id}/summary", json=body, headers=csrf_headers(c)).status_code == 404
    m = as_user(client, member)
    assert m.patch(f"/api/meetings/{with_summary.id}/summary", json=body).status_code == 403


def test_export_markdown_contains_the_recap_with_clock_citations(client, member, with_summary):
    r = as_user(client, member).get(f"/api/meetings/{with_summary.id}/export.md")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/markdown")
    assert "attachment" in r.headers["content-disposition"] and ".md" in r.headers["content-disposition"]
    body = r.text
    assert body.startswith("# Sinkron mingguan") and "Rapat memutuskan rilis hari Jumat." in body
    assert "## Keputusan" in body and "Rilis hari Jumat" in body and "[00:00" in body
    assert "- [ ] Siapkan catatan rilis" in body and "Member" in body and "18-12-2026" in body


def test_export_markdown_for_non_participant_404(client, db, with_summary):
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    r = as_user(client, outsider).get(f"/api/meetings/{with_summary.id}/export.md")
    assert r.status_code == 404 and "Rilis" not in r.text


def test_export_without_a_summary_explains(client, db, member):
    m = create_meeting(db, member, "Belum", NOW, [])
    r = as_user(client, member).get(f"/api/meetings/{m.id}/export.md")
    assert r.status_code == 404 and "belum tersedia" in r.json()["detail"].lower()


def test_regenerate_queues_a_summarize_job(client, db, member, with_summary):
    from metups.db.models import Job

    c = as_user(client, member)
    r = c.post(f"/api/meetings/{with_summary.id}/summary/regenerate", headers=csrf_headers(c))
    assert r.status_code == 202
    job = db.get(Job, r.json()["job_id"])
    assert (job.kind, job.state) == ("summarize", "queued")
    assert c.post(f"/api/meetings/{with_summary.id}/summary/regenerate", headers=csrf_headers(c)).status_code == 409  # sudah antre


def test_regenerate_is_refused_while_the_meeting_is_still_processing(client, db, member):
    m = create_meeting(db, member, "Belum", NOW, [])
    c = as_user(client, member)
    assert c.post(f"/api/meetings/{m.id}/summary/regenerate", headers=csrf_headers(c)).status_code == 409


def test_regenerate_by_non_participant_is_404(client, db, with_summary):
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    c = as_user(client, outsider)
    assert c.post(f"/api/meetings/{with_summary.id}/summary/regenerate", headers=csrf_headers(c)).status_code == 404


def test_a_summarize_job_runs_only_the_summarize_stage(db, with_summary):
    from metups.pipeline.stages import stages_for

    assert [s.name for s in stages_for("summarize")] == ["summarize"]
    assert [s.name for s in stages_for("process")] == [s.name for s in default_stages()]


def test_my_open_action_items_only(client, db, member, other_member, with_summary):
    done = ActionItem(meeting_id=with_summary.id, text="Sudah beres", owner_user_id=member.id, done=True, source_segment_ids=[])
    theirs = ActionItem(meeting_id=with_summary.id, text="Punya orang lain", owner_user_id=other_member.id, source_segment_ids=[])
    db.add_all([done, theirs])
    db.commit()
    rows = as_user(client, member).get("/api/action-items?owner=me&status=open").json()
    assert {r["text"] for r in rows} == {"Siapkan catatan rilis"} and {r["done"] for r in rows} == {False}
    assert rows[0]["meeting_title"] == "Sinkron mingguan" and rows[0]["meeting_id"] == with_summary.id and rows[0]["due_date"] == "2026-12-18"


def test_action_items_status_filter_and_all(client, db, member, with_summary):
    db.add(ActionItem(meeting_id=with_summary.id, text="Sudah beres", owner_user_id=member.id, done=True, source_segment_ids=[]))
    db.commit()
    c = as_user(client, member)
    assert {r["text"] for r in c.get("/api/action-items?owner=me&status=done").json()} == {"Sudah beres"}
    assert len(c.get("/api/action-items?owner=me&status=all").json()) == 2
    assert c.get("/api/action-items?status=bogus").status_code == 422


def test_action_items_of_invisible_meetings_are_never_listed(client, db, member, other_member, with_summary):
    private = create_meeting(db, other_member, "Privat", NOW, [])
    db.add(ActionItem(meeting_id=private.id, text="Rahasia", owner_user_id=member.id, source_segment_ids=[]))  # pemilik tugas bukan peserta
    db.commit()
    assert "Rahasia" not in as_user(client, member).get("/api/action-items?owner=me&status=all").text


def test_toggle_action_item(client, db, member, with_summary):
    item = db.scalar(select(ActionItem).where(ActionItem.meeting_id == with_summary.id))
    c = as_user(client, member)
    r = c.patch(f"/api/action-items/{item.id}", json={"done": True}, headers=csrf_headers(c))
    assert r.status_code == 200 and r.json()["done"] is True
    db.refresh(item)
    assert item.done is True


def test_toggle_action_item_on_invisible_meeting_404(client, db, with_summary):
    outsider = User(email="luar@example.test", name="Luar", password_hash=hash_password("kata-sandi-aman-123"), role="member")
    db.add(outsider)
    db.flush()
    item = db.scalar(select(ActionItem).where(ActionItem.meeting_id == with_summary.id))
    c = as_user(client, outsider)
    assert c.patch(f"/api/action-items/{item.id}", json={"done": True}, headers=csrf_headers(c)).status_code == 404
    db.refresh(item)
    assert item.done is False


def test_action_items_need_login_and_csrf(client, db, member, with_summary):
    item = db.scalar(select(ActionItem).where(ActionItem.meeting_id == with_summary.id))
    assert client.get("/api/action-items").status_code == 401
    assert as_user(client, member).patch(f"/api/action-items/{item.id}", json={"done": True}).status_code == 403


def test_regenerate_is_refused_when_there_is_no_transcript_to_summarise(client, db, member):
    # Temuan review S11.1: rapat yang gagal sebelum align berubah menjadi "selesai" dengan rekap kosong dan galat aslinya hilang.
    from helpers import make

    from metups.db.models import Meeting

    m = make(db, member, "Gagal sebelum align", NOW)
    m.status = "failed"
    db.flush()
    c = as_user(client, member)
    r = c.post(f"/api/meetings/{m.id}/summary/regenerate", headers=csrf_headers(c))
    assert r.status_code == 409 and "proses ulang" in r.json()["detail"].lower()
    db.expire_all()
    assert db.get(Meeting, m.id).status == "failed"
