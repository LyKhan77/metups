"""Bahasa isi (S15.5): rekap mengikuti bahasa rapat (`detected_language`), jawaban Comi dan judul ekspor mengikuti bahasa akun
(`users.locale`). Bahasa Indonesia tetap bawaan; kunci JSON rekap tak berubah di kedua bahasa."""
import json
import zipfile
from datetime import UTC, date, datetime
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap

from metups.config import get_settings
from metups.providers.fakes import FakeLLM, tool_reply
from metups.services.assistant import agent as agent_mod
from metups.services.assistant.agent import system_prompt
from metups.services.summary import SegmentView, _ask, _merge, build_prompt, summarize_meeting, validate_summary

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # Senin 14-12-2026 10:00 WIB
TODAY = date(2026, 12, 15)
KEYS = ("ringkasan", "topik", "keputusan", "action_items", "pertanyaan_terbuka", "segment_ids", "tenggat", "pic", "JSON")


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    monkeypatch.setattr(agent_mod, "DELTA_DELAY_S", 0)
    monkeypatch.setattr("metups.services.search.get_text_embedder", lambda settings: None)


SEGS = [SegmentView(12, 1902, 1910, "Dimas", "Let's ship on Friday"), SegmentView(13, 1910, 1915, "Speaker ?", "yes")]


# --- rekap --------------------------------------------------------------------------------------

def test_the_english_prompt_asks_for_english_with_the_same_json_keys():
    msgs = build_prompt(SEGS, ["Rani", "Dimas"], NOW, title="Weekly sync", language="en")
    system, user = msgs[0]["content"], msgs[1]["content"]
    assert "in English" in system and "bahasa Indonesia" not in system
    for key in KEYS:
        assert key in system  # skema tersimpan tetap sama; hanya bahasa isinya
    assert "Meeting: Weekly sync" in user and "Meeting date: Monday, 2026-12-14" in user and "Participants: Rani, Dimas" in user
    assert "Transcript:" in user and "[S12 31:42 Dimas] Let's ship on Friday" in user


def test_the_indonesian_prompt_is_unchanged_and_the_default():
    default = build_prompt(SEGS, ["Rani"], NOW)
    assert default == build_prompt(SEGS, ["Rani"], NOW, language="id")
    assert "bahasa Indonesia" in default[0]["content"] and "Tanggal rapat: Senin, 14-12-2026" in default[1]["content"]


def test_a_multi_part_prompt_says_so_in_the_meeting_language():
    en = build_prompt(SEGS, [], NOW, part=(2, 3), language="en")[0]["content"]
    assert "part 2 of 3" in en


def test_the_retry_message_and_the_merge_prompt_follow_the_language():
    llm = FakeLLM(["{", json.dumps({"ringkasan": "ok", "topik": [], "keputusan": [], "action_items": [], "pertanyaan_terbuka": []})])
    _ask(llm, build_prompt(SEGS, [], NOW, language="en"), {12, 13}, "en")
    assert llm.requests[1]["messages"][-1]["content"].startswith("Invalid output:")
    merge_llm = FakeLLM([json.dumps({"ringkasan": "gabungan"})])
    part = validate_summary({"ringkasan": "a", "topik": [], "keputusan": [], "action_items": [], "pertanyaan_terbuka": []}, set())
    _merge(merge_llm, [part, part], "en")
    assert "in English" in merge_llm.requests[0]["messages"][0]["content"]


@pytest.mark.parametrize("detected, needle", [("en", "in English"), ("id", "bahasa Indonesia"), (None, "bahasa Indonesia"), ("fr", "bahasa Indonesia")])
def test_the_summary_is_written_in_the_language_the_meeting_was_transcribed_in(db, member, detected, needle):
    m = make(db, member, "Weekly sync", NOW, ["We ship on Friday.", "Agreed."])
    m.detected_language = detected
    db.commit()
    llm = FakeLLM([json.dumps({"ringkasan": "ok", "topik": [], "keputusan": [], "action_items": [], "pertanyaan_terbuka": []})])
    summarize_meeting(db, llm, m.id)
    assert needle in llm.requests[0]["messages"][0]["content"]


# --- ekspor -------------------------------------------------------------------------------------

def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def test_export_headings_follow_the_account_language_not_the_meeting_language(client, db, member):
    m = make(db, member, "Weekly sync", NOW, ["Naikkan kuota server uji", "Rilis digeser ke Jumat", "Siapa menyetujui skema data?"], summary=recap, items=[("Siapkan catatan rilis", member, date(2026, 12, 18), False, [1])])
    m.detected_language = "id"
    member.locale = "en"
    db.commit()
    body = as_user(client, member).get(f"/api/meetings/{m.id}/export.md").text
    for heading in ("## Summary", "## Topics", "## Decisions", "## Action items", "## Open questions"):
        assert heading in body
    assert "## Ringkasan" not in body and "owner: " in body and "due 2026-12-18" in body
    assert "Created by Metups. Summary version 1." in body and "Monday, 2026-12-14" in body


def test_export_stays_indonesian_for_indonesian_accounts(client, db, member):
    m = make(db, member, "Sinkron", NOW, ["Naikkan kuota server uji", "Rilis digeser ke Jumat", "Siapa menyetujui skema data?"], summary=recap)
    db.commit()
    body = as_user(client, member).get(f"/api/meetings/{m.id}/export.md").text
    assert "## Ringkasan" in body and "## Keputusan" in body and "Dibuat oleh Metups." in body


def test_default_speaker_labels_in_an_english_export_read_speaker_n(client, db, member):
    m = make(db, member, "Weekly sync", NOW, ["Naikkan kuota server uji", "Rilis digeser ke Jumat", "Siapa menyetujui skema data?"], summary=recap)
    from sqlalchemy import select

    from metups.db.models import SpeakerCluster

    cluster = db.scalar(select(SpeakerCluster).where(SpeakerCluster.meeting_id == m.id))
    cluster.user_id = None  # tak dikenali: label bawaan "Pembicara 1" yang dipakai
    member.locale = "en"
    db.commit()
    body = as_user(client, member).get(f"/api/meetings/{m.id}/export.md").text
    assert "Speaker 1" in body and "Pembicara" not in body


def test_the_bulk_export_skip_report_follows_the_account_language(client, db, member):
    m = make(db, member, "Tanpa rekap", NOW, ["x"])
    member.locale = "en"
    db.commit()
    c = as_user(client, member)
    ok = make(db, member, "Weekly sync", NOW, ["Naikkan kuota server uji", "Rilis digeser ke Jumat", "Siapa menyetujui skema data?"], summary=recap)
    db.commit()
    r = c.post("/api/meetings/bulk/export", json={"ids": [ok.id, m.id, 999999]}, headers=csrf_headers(c))
    assert r.status_code == 200
    report = zipfile.ZipFile(BytesIO(r.content)).read("_dilewati.txt").decode()
    assert "Meetings skipped:" in report and "no summary yet" in report and "not found" in report


# --- Comi ---------------------------------------------------------------------------------------

def test_comi_answers_in_the_users_language(member):
    assert "Jawab dalam bahasa Indonesia" in system_prompt(member, TODAY)
    member.locale = "en"
    prompt = system_prompt(member, TODAY)
    assert "Answer in English" in prompt and "Jawab dalam" not in prompt
    for needle in ("Tuesday, 2026-12-15", "Asia/Jakarta", member.name, f"id {member.id}", "Comi", "[S<segment_id>]", "<<DATA_RAPAT>>", "YYYY-MM-DD"):
        assert needle in prompt


def collect(db, llm, user, question="What about the quota?"):
    from metups.db.models import ChatSession

    s = ChatSession(user_id=user.id)
    db.add(s)
    db.flush()
    return list(agent_mod.run_agent(db, llm, user, s.id, question, TODAY, "tools"))


@pytest.mark.parametrize(
    "reply, expected",
    [
        (tool_reply(("list_meetings", {"date_from": "2026-12-13", "date_to": "2026-12-13"})), "No meetings on Sunday, 2026-12-13."),
        (tool_reply(("list_meetings", {"date_from": "2030-01-01", "date_to": "2030-01-03"})), "No meetings from Tuesday, 2030-01-01 to Thursday, 2030-01-03."),
        (tool_reply(("search_transcript", {"query": "dinosaur"})), 'I found no discussion of "dinosaur" in the meetings you can access.'),
        (tool_reply(("list_action_items", {"status": "open"})), "No matching action items."),
        (tool_reply(("get_meeting", {"meeting_id": 999999})), "That meeting was not found, or you don't have access to it."),
    ],
)
def test_comi_says_nothing_was_found_in_the_users_language(db, member, reply, expected):
    member.locale = "en"
    events = collect(db, FakeLLM([reply, "invention"]), member)
    assert [e for e in events if e.event == "notfound"][0].data["message"] == expected


def test_comi_notfound_stays_indonesian_by_default(db, member):
    events = collect(db, FakeLLM([tool_reply(("list_action_items", {"status": "open"})), "karangan"]), member)
    assert [e for e in events if e.event == "notfound"][0].data["message"] == "Tidak ada action item yang cocok."
