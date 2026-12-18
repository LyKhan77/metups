from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import select

from metups.db.models import Meeting
from metups.errors import InvalidInput, NotFound
from metups.services.meetings import create_meeting, get_meeting_for, list_meetings
from metups.services.visibility import visible_meeting_ids

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)  # 10:00 WIB, Senin 14 Des


@pytest.fixture
def member_meeting(db, member):
    return create_meeting(db, member, "Sinkronisasi mingguan", NOW, [])


@pytest.fixture
def other_member_meeting(db, other_member):
    return create_meeting(db, other_member, "Rapat rahasia tim lain", NOW, [])


def get_as(client, user, path):
    """GET sebagai pengguna lain tanpa mengganggu sesi `client`."""
    other = TestClient(client.app)
    assert login(other, user).status_code == 200
    return other.get(path)


def ids(db, user) -> set[int]:
    return set(db.scalars(visible_meeting_ids(user)))


# --- visibilitas -------------------------------------------------------------------

def test_non_participant_gets_404(client, other_member, member_meeting):
    assert get_as(client, other_member, f"/api/meetings/{member_meeting.id}").status_code == 404


def test_admin_sees_all(client, admin, member_meeting):
    assert get_as(client, admin, f"/api/meetings/{member_meeting.id}").status_code == 200


def test_participant_sees_it(client, member, member_meeting):
    assert get_as(client, member, f"/api/meetings/{member_meeting.id}").status_code == 200


def test_missing_and_invisible_meetings_look_identical(client, other_member, member_meeting):
    hidden = get_as(client, other_member, f"/api/meetings/{member_meeting.id}")
    missing = get_as(client, other_member, "/api/meetings/999999")
    assert (hidden.status_code, hidden.json()) == (missing.status_code, missing.json()) == (404, {"detail": "Rapat tidak ditemukan."})


def test_visible_ids_member_vs_admin(db, member, other_member, admin, member_meeting, other_member_meeting):
    assert ids(db, member) == {member_meeting.id}
    assert ids(db, other_member) == {other_member_meeting.id}
    assert {member_meeting.id, other_member_meeting.id} <= ids(db, admin)


def test_get_meeting_for_raises_not_found_for_non_participant(db, other_member, member_meeting):
    with pytest.raises(NotFound):
        get_meeting_for(db, other_member, member_meeting.id)


def test_added_participant_gains_access(client, db, member, other_member):
    m = create_meeting(db, member, "Bersama", NOW, [other_member.id])
    assert get_as(client, other_member, f"/api/meetings/{m.id}").status_code == 200


# --- pembuatan ----------------------------------------------------------------------

def test_creator_is_always_participant(db, member):
    m = create_meeting(db, member, "X", NOW, [])
    assert member.id in {p.user_id for p in m.participants}


def test_participant_ids_are_deduplicated_and_include_creator_once(db, member, other_member):
    m = create_meeting(db, member, "X", NOW, [other_member.id, other_member.id, member.id])
    assert sorted(p.user_id for p in m.participants) == sorted([member.id, other_member.id])


@pytest.mark.parametrize("bad", ["", "   ", "x" * 201])
def test_title_must_be_1_to_200_chars(db, member, bad):
    with pytest.raises(InvalidInput):
        create_meeting(db, member, bad, NOW, [])


def test_unknown_or_inactive_participant_is_rejected(db, member, inactive_user):
    for bad in ([999999], [inactive_user.id]):
        with pytest.raises(InvalidInput):
            create_meeting(db, member, "X", NOW, bad)


def test_create_via_api_returns_participants_with_names(client, logged_in_member, other_member):
    r = client.post(
        "/api/meetings",
        json={"title": "  Rapat produk  ", "started_at": "2026-12-14T10:00:00+07:00", "participant_ids": [other_member.id]},
        headers=csrf_headers(client),
    )
    body = r.json()
    assert r.status_code == 201 and body["title"] == "Rapat produk" and body["status"] == "uploading"
    assert {p["name"] for p in body["participants"]} == {logged_in_member.name, other_member.name}
    assert set(body["participants"][0]) == {"id", "name"}  # tanpa email


def test_create_requires_login_and_csrf(client, logged_in_member):
    payload = {"title": "X", "started_at": "2026-12-14T10:00:00+07:00", "participant_ids": []}
    assert client.post("/api/meetings", json=payload).status_code == 403
    client.cookies.clear()
    assert client.post("/api/meetings", json=payload).status_code == 401


@pytest.mark.parametrize(
    "patch",
    [{"title": ""}, {"started_at": "2026-12-14T10:00:00"}, {"started_at": "kemarin"}, {"participant_ids": [999999]}],
    ids=["empty title", "naive datetime", "garbage datetime", "unknown participant"],
)
def test_create_rejects_bad_input_with_422(client, logged_in_member, patch):
    payload = {"title": "X", "started_at": "2026-12-14T10:00:00+07:00", "participant_ids": [], **patch}
    assert client.post("/api/meetings", json=payload, headers=csrf_headers(client)).status_code == 422


# --- daftar --------------------------------------------------------------------------

def test_list_filters_by_local_date(db, member):
    # 2026-12-14 17:30 UTC = 15 Des 00:30 WIB
    m = create_meeting(db, member, "Larut", datetime(2026, 12, 14, 17, 30, tzinfo=UTC), [])
    assert m not in list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14), None)
    assert m in list_meetings(db, member, date(2026, 12, 15), date(2026, 12, 15), None)


def test_list_hides_invisible(db, member, other_member_meeting):
    assert other_member_meeting not in list_meetings(db, member, None, None, None)


def test_admin_list_includes_everything(db, admin, member_meeting, other_member_meeting):
    got = list_meetings(db, admin, None, None, None)
    assert member_meeting in got and other_member_meeting in got


def test_list_is_newest_first(db, member):
    old = create_meeting(db, member, "Lama", NOW - timedelta(days=7), [])
    new = create_meeting(db, member, "Baru", NOW, [])
    assert list_meetings(db, member, None, None, None)[:2] == [new, old]


def test_range_end_date_is_inclusive_and_start_exclusive_of_previous_day(db, member):
    a = create_meeting(db, member, "Sore", datetime(2026, 12, 14, 9, 0, tzinfo=UTC), [])  # 16:00 WIB 14 Des
    b = create_meeting(db, member, "Besok", datetime(2026, 12, 15, 2, 0, tzinfo=UTC), [])  # 09:00 WIB 15 Des
    got = list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 15), None)
    assert a in got and b in got
    assert b not in list_meetings(db, member, date(2026, 12, 14), date(2026, 12, 14), None)


def test_title_search_is_case_insensitive_and_literal(db, member):
    a = create_meeting(db, member, "Review Anggaran 100%", NOW, [])
    b = create_meeting(db, member, "Review lain", NOW, [])
    assert list_meetings(db, member, None, None, "anggaran") == [a]
    assert list_meetings(db, member, None, None, "100%") == [a]  # % bukan wildcard
    assert list_meetings(db, member, None, None, "%") == [a]
    assert set(list_meetings(db, member, None, None, "review")) == {a, b}


def test_list_via_api_filters_and_hides(client, db, logged_in_member, other_member_meeting):
    mine = create_meeting(db, logged_in_member, "Punya saya", NOW, [])
    rows = client.get("/api/meetings", params={"from": "2026-12-14", "to": "2026-12-14", "q": "saya"}).json()
    assert [r["id"] for r in rows] == [mine.id]
    assert other_member_meeting.id not in [r["id"] for r in client.get("/api/meetings").json()]


def test_list_rejects_inverted_range_and_bad_limit(client, logged_in_member):
    assert client.get("/api/meetings", params={"from": "2026-12-15", "to": "2026-12-14"}).status_code == 422
    assert client.get("/api/meetings", params={"limit": 0}).status_code == 422
    assert client.get("/api/meetings", params={"limit": 501}).status_code == 422


def test_list_limit_caps_rows(client, db, logged_in_member):
    for i in range(3):
        create_meeting(db, logged_in_member, f"R{i}", NOW + timedelta(hours=i), [])
    assert len(client.get("/api/meetings", params={"limit": 2}).json()) == 2


def test_list_requires_login(client):
    assert client.get("/api/meetings").status_code == 401


def test_all_meeting_queries_go_through_visibility(db, member, other_member_meeting):
    """Penjaga struktural: tak ada jalur baca yang melewati `visible_meeting_ids`."""
    assert db.scalar(select(Meeting).where(Meeting.id == other_member_meeting.id)) is not None  # ada di DB
    with pytest.raises(NotFound):
        get_meeting_for(db, member, other_member_meeting.id)
    assert other_member_meeting not in list_meetings(db, member, None, None, other_member_meeting.title)
