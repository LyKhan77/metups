import json
from datetime import UTC, date, datetime

import pytest

from metups.config import get_settings
from metups.errors import InvalidInput, NotFound
from metups.providers.fakes import FakeTextEmbedder
from metups.services.assistant import tools
from metups.services.assistant.tools import TOOL_SPECS, call_tool, get_meeting, list_action_items, list_meetings, search_transcript
from helpers import make, recap

MON = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # Senin 14-12-2026 10:00 WIB
TUE = datetime(2026, 12, 15, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    # tanpa model: pencarian memakai kata kunci saja, deterministik
    monkeypatch.setattr("metups.services.search.get_text_embedder", lambda settings: None)


# --- list_meetings ------------------------------------------------------------------------------

def test_list_meetings_empty_day_returns_empty_list(db, member):
    make(db, member, "Senin", MON)
    assert list_meetings(db, member, date(2026, 12, 13), date(2026, 12, 13)) == []


def test_list_meetings_future_date_empty(db, member):
    assert list_meetings(db, member, date(2030, 1, 1), date(2030, 1, 1)) == []


def test_list_meetings_returns_visible_meetings_in_the_range_with_what_comi_needs(db, member, other_member):
    m = make(db, member, "Sinkron mingguan", MON, ["Kita rilis Jumat", "Setuju"], participants=[other_member], summary=recap)
    make(db, member, "Selasa", TUE)
    (row,) = list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14))
    assert row["meeting_id"] == m.id and row["title"] == "Sinkron mingguan"
    assert row["started_at"].startswith("2026-12-14T10:00") and row["date"] == "Senin, 14-12-2026"
    assert {p["name"] for p in row["participants"]} == {member.name, other_member.name} and all("id" in p for p in row["participants"])
    assert row["summary"] == "Rilis digeser ke Jumat."


def test_list_meetings_never_shows_invisible_meetings(db, member, other_member):
    make(db, other_member, "Rahasia", MON)
    assert list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14)) == []


def test_list_meetings_date_to_is_inclusive_in_jakarta_time(db, member):
    late = datetime(2026, 12, 14, 16, 59, tzinfo=UTC)  # 23:59 WIB
    make(db, member, "Larut", late)
    assert len(list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14))) == 1


def test_list_meetings_can_be_narrowed_to_a_participant(db, member, other_member, admin):
    a = make(db, member, "Dengan other", MON, participants=[other_member])
    make(db, member, "Tanpa other", MON)
    rows = list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14), participant_id=other_member.id)
    assert [r["meeting_id"] for r in rows] == [a.id]
    assert list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14), participant_id=admin.id) == []


def test_list_meetings_without_a_summary_says_so(db, member):
    make(db, member, "Belum direkap", MON)
    (row,) = list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14))
    assert row["summary"] is None and row["status"] == "done"


def test_list_meetings_is_capped(db, member):
    for i in range(35):
        make(db, member, f"Rapat {i}", MON)
    assert len(list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14))) == 30


# --- get_meeting ----------------------------------------------------------------------------------

def test_get_meeting_returns_recap_and_the_segments_it_cites(db, member):
    m = make(db, member, "Sinkron", MON, ["Kita rilis Jumat", "Siapa menyetujui?", "Obrolan lain"], summary=recap)
    out = get_meeting(db, member, m.id)
    assert out["title"] == "Sinkron" and out["summary"]["ringkasan"] == "Rilis digeser ke Jumat."
    assert [s["segment_id"] for s in out["segments"]] == [m.segs[0].id, m.segs[1].id]  # hanya yang dikutip rekap
    first = out["segments"][0]
    assert first["start_s"] == 0.0 and first["speaker"] == member.name and first["text"] == "Kita rilis Jumat"
    assert out["transcript_truncated"] is False


def test_get_meeting_without_a_recap_gives_the_start_of_the_transcript(db, member):
    m = make(db, member, "Belum direkap", MON, [f"ucapan {i}" for i in range(40)])
    out = get_meeting(db, member, m.id)
    assert out["summary"] is None and len(out["segments"]) == 30 and out["transcript_truncated"] is True
    assert out["segments"][0]["text"] == "ucapan 0"


def test_get_meeting_invisible_raises_not_found(db, member, other_member):
    m = make(db, other_member, "Rahasia", MON)
    with pytest.raises(NotFound):
        get_meeting(db, member, m.id)


def test_get_meeting_invisible_and_missing_are_indistinguishable(db, member, other_member):
    m = make(db, other_member, "Rahasia", MON)
    with pytest.raises(NotFound) as hidden:
        get_meeting(db, member, m.id)
    with pytest.raises(NotFound) as missing:
        get_meeting(db, member, 999_999)
    assert str(hidden.value) == str(missing.value)


def test_get_meeting_admin_sees_any_meeting(db, other_member, admin):
    m = make(db, other_member, "Rapat orang lain", MON)
    assert get_meeting(db, admin, m.id)["title"] == "Rapat orang lain"


# --- search_transcript ------------------------------------------------------------------------------

def test_search_transcript_returns_citable_hits(db, member):
    m = make(db, member, "Server", MON, ["Naikkan kuota server uji", "Makan siang"])
    (hit,) = search_transcript(db, member, "kuota")
    assert hit["segment_id"] == m.segs[0].id and hit["meeting_id"] == m.id and hit["meeting_title"] == "Server"
    assert hit["start_s"] == 0.0 and hit["speaker"] == member.name and "kuota" in hit["text"] and 0 < hit["score"] <= 1


def test_search_transcript_never_returns_invisible_meetings(db, member, other_member):
    make(db, other_member, "Anggaran", MON, ["Usulan anggaran"])
    assert search_transcript(db, member, "anggaran") == []


def test_search_transcript_respects_dates(db, member):
    make(db, member, "Senin", MON, ["rilis Jumat"])
    make(db, member, "Selasa", TUE, ["rilis Sabtu"])
    hits = search_transcript(db, member, "rilis", date(2026, 12, 15), date(2026, 12, 15))
    assert [h["text"] for h in hits] == ["rilis Sabtu"]


# --- list_action_items --------------------------------------------------------------------------------

def test_list_action_items_scoped_to_visible(db, member, other_member):
    make(db, other_member, "Rahasia", MON, ["a"], items=[("Tugas rahasia", other_member, None, False, [0])])
    assert list_action_items(db, member) == []


def test_list_action_items_carries_owner_due_and_sources(db, member, other_member):
    m = make(db, member, "Sinkron", MON, ["a", "b"], participants=[other_member], items=[("Siapkan catatan", other_member, date(2026, 12, 18), False, [1])])
    (row,) = list_action_items(db, member)
    assert row["text"] == "Siapkan catatan" and row["owner"] == other_member.name and row["owner_id"] == other_member.id
    assert row["due_date"] == "2026-12-18" and row["done"] is False
    assert row["meeting_id"] == m.id and row["meeting_title"] == "Sinkron" and row["source_segment_ids"] == [m.segs[1].id]


def test_list_action_items_filters_by_owner_and_status(db, member, other_member):
    make(db, member, "S", MON, ["a"], participants=[other_member], items=[
        ("Milik member", member, None, False, [0]),
        ("Milik other, selesai", other_member, None, True, [0]),
        ("Milik other, terbuka", other_member, None, False, [0]),
    ])
    assert {r["text"] for r in list_action_items(db, member, owner_id=other_member.id)} == {"Milik other, selesai", "Milik other, terbuka"}
    assert [r["text"] for r in list_action_items(db, member, status="open", owner_id=other_member.id)] == ["Milik other, terbuka"]
    assert [r["text"] for r in list_action_items(db, member, status="done")] == ["Milik other, selesai"]
    assert len(list_action_items(db, member)) == 3


def test_list_action_items_date_range_means_due_date(db, member):
    make(db, member, "S", MON, ["a"], items=[
        ("Jatuh tempo Rabu", member, date(2026, 12, 16), False, [0]),
        ("Jatuh tempo bulan depan", member, date(2027, 1, 5), False, [0]),
        ("Tanpa tenggat", member, None, False, [0]),
    ])
    rows = list_action_items(db, member, date_from=date(2026, 12, 14), date_to=date(2026, 12, 20))
    assert [r["text"] for r in rows] == ["Jatuh tempo Rabu"]  # tugas tanpa tenggat tak masuk rentang tanggal


def test_list_action_items_with_an_unknown_status_is_rejected(db, member):
    with pytest.raises(InvalidInput):
        list_action_items(db, member, status="selesai")


# --- TOOL_SPECS dan call_tool ---------------------------------------------------------------------------

def test_tool_specs_do_not_expose_user_id():
    assert all("user_id" not in json.dumps(t) for t in TOOL_SPECS)


def test_tool_specs_describe_exactly_the_four_tools_in_function_calling_format():
    assert [t["function"]["name"] for t in TOOL_SPECS] == ["list_meetings", "get_meeting", "search_transcript", "list_action_items"]
    for t in TOOL_SPECS:
        fn = t["function"]
        assert t["type"] == "function" and fn["description"] and fn["parameters"]["type"] == "object"
        assert fn["parameters"]["additionalProperties"] is False


def test_tool_specs_require_the_arguments_the_functions_cannot_do_without():
    required = {t["function"]["name"]: t["function"]["parameters"]["required"] for t in TOOL_SPECS}
    assert required == {"list_meetings": ["date_from", "date_to"], "get_meeting": ["meeting_id"], "search_transcript": ["query"], "list_action_items": []}


def test_call_tool_parses_iso_dates_and_dispatches(db, member):
    m = make(db, member, "Senin", MON)
    rows = call_tool(db, member, "list_meetings", {"date_from": "2026-12-14", "date_to": "2026-12-14"})
    assert [r["meeting_id"] for r in rows] == [m.id]


def test_call_tool_results_are_json_serialisable(db, member, other_member):
    m = make(db, member, "S", MON, ["Kita rilis Jumat", "Setuju kuota"], participants=[other_member], summary=recap, items=[("T", other_member, date(2026, 12, 18), False, [0])])
    for name, args in [
        ("list_meetings", {"date_from": "2026-12-14", "date_to": "2026-12-14"}),
        ("get_meeting", {"meeting_id": m.id}),
        ("search_transcript", {"query": "kuota"}),
        ("list_action_items", {}),
    ]:
        json.dumps(call_tool(db, member, name, args))


def test_call_tool_rejects_a_user_id_supplied_by_the_model(db, member, admin):
    with pytest.raises(InvalidInput, match="user_id"):
        call_tool(db, member, "list_action_items", {"user_id": admin.id})


def test_call_tool_cannot_be_talked_into_reading_another_users_meeting(db, member, other_member):
    m = make(db, other_member, "Rahasia", MON)
    with pytest.raises(NotFound):
        call_tool(db, member, "get_meeting", {"meeting_id": m.id})


def test_call_tool_unknown_tool(db, member):
    with pytest.raises(InvalidInput, match="tidak dikenal"):
        call_tool(db, member, "delete_meeting", {})


@pytest.mark.parametrize("bad", ["14-12-2026", "kemarin", "2026-13-01", "2026-02-30", "", 20261214, None])
def test_call_tool_rejects_dates_that_are_not_iso(db, member, bad):
    with pytest.raises(InvalidInput, match="YYYY-MM-DD"):
        call_tool(db, member, "list_meetings", {"date_from": bad, "date_to": "2026-12-14"})


def test_call_tool_rejects_a_reversed_range(db, member):
    with pytest.raises(InvalidInput, match="sebelum"):
        call_tool(db, member, "list_meetings", {"date_from": "2026-12-15", "date_to": "2026-12-14"})


def test_call_tool_requires_required_arguments(db, member):
    with pytest.raises(InvalidInput, match="date_to"):
        call_tool(db, member, "list_meetings", {"date_from": "2026-12-14"})


@pytest.mark.parametrize("shape", [int, str, float])
def test_call_tool_accepts_integers_the_model_wrote_as_text_or_float(db, member, shape):
    m = make(db, member, "S", MON)
    assert call_tool(db, member, "get_meeting", {"meeting_id": shape(m.id)})["meeting_id"] == m.id


@pytest.mark.parametrize("bad", ["lima", 5.5, True, None, [1]])
def test_call_tool_rejects_non_integer_ids(db, member, bad):
    with pytest.raises(InvalidInput, match="meeting_id"):
        call_tool(db, member, "get_meeting", {"meeting_id": bad})


def test_call_tool_blank_query_is_rejected(db, member):
    with pytest.raises(InvalidInput, match="query"):
        call_tool(db, member, "search_transcript", {"query": "   "})
