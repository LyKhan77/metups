"""S14.1: PATCH /api/meetings/{id} (judul dan peserta). Hanya pembuat rapat atau admin."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make
from sqlalchemy import select

from metups.db.models import Meeting, MeetingParticipant, SpeakerCluster

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def patch(client, user, meeting_id, body, headers=True):
    c = as_user(client, user)
    return c.patch(f"/api/meetings/{meeting_id}", json=body, headers=csrf_headers(c) if headers else {})


def participant_ids(db, meeting_id) -> set[int]:
    db.expire_all()
    return set(db.scalars(select(MeetingParticipant.user_id).where(MeetingParticipant.meeting_id == meeting_id)))


def test_the_creator_renames_the_meeting_and_the_title_is_trimmed(client, db, member, other_member):
    m = make(db, member, "Judul lama", T0, participants=[other_member])
    r = patch(client, member, m.id, {"title": "  Judul baru  "})
    assert r.status_code == 200 and r.json()["title"] == "Judul baru"
    assert participant_ids(db, m.id) == {member.id, other_member.id}  # peserta tak disentuh bila tak dikirim


def test_an_admin_who_is_neither_creator_nor_participant_may_edit(client, db, admin, member):
    m = make(db, member, "Milik member", T0)
    assert patch(client, admin, m.id, {"title": "Disunting admin"}).status_code == 200


def test_a_participant_who_is_not_the_creator_may_not_edit(client, db, member, other_member):
    m = make(db, member, "Milik member", T0, participants=[other_member])
    r = patch(client, other_member, m.id, {"title": "Diam-diam"})
    assert r.status_code == 403 and "pembuat" in r.json()["detail"].lower()
    db.expire_all()
    assert db.get(Meeting, m.id).title == "Milik member"


def test_a_meeting_the_user_cannot_see_is_not_found_not_forbidden(client, db, member, other_member):
    m = make(db, member, "Rahasia", T0)
    assert patch(client, other_member, m.id, {"title": "x"}).status_code == 404


@pytest.mark.parametrize("title", ["", "   ", "x" * 201])
def test_an_empty_or_too_long_title_is_refused(client, db, member, title):
    m = make(db, member, "Judul lama", T0)
    assert patch(client, member, m.id, {"title": title}).status_code == 422
    db.expire_all()
    assert db.get(Meeting, m.id).title == "Judul lama"


def test_an_empty_patch_is_refused_rather_than_silently_ignored(client, db, member):
    m = make(db, member, "Judul", T0)
    assert patch(client, member, m.id, {}).status_code == 422


def test_participants_are_replaced_and_the_creator_always_stays(client, db, member, other_member, admin):
    m = make(db, member, "Rapat", T0, participants=[other_member])
    r = patch(client, member, m.id, {"participant_ids": [admin.id]})  # pembuat tak disebut: tetap peserta
    assert r.status_code == 200
    assert participant_ids(db, m.id) == {member.id, admin.id}
    assert sorted(p["id"] for p in r.json()["participants"]) == sorted([member.id, admin.id])


def test_an_unknown_or_inactive_participant_is_refused_and_nothing_changes(client, db, member, other_member, inactive_user):
    m = make(db, member, "Rapat", T0, participants=[other_member])
    assert patch(client, member, m.id, {"participant_ids": [inactive_user.id]}).status_code == 422
    assert patch(client, member, m.id, {"participant_ids": [999_999]}).status_code == 422
    assert participant_ids(db, m.id) == {member.id, other_member.id}


def test_a_removed_participant_loses_access_and_their_speaker_assignment_is_cleared(client, db, member, other_member):
    m = make(db, member, "Rapat", T0, participants=[other_member])
    named = SpeakerCluster(meeting_id=m.id, label="Pembicara 2", user_id=other_member.id, match_score=0.8)
    db.add(named)
    db.flush()
    assert as_user(client, other_member).get(f"/api/meetings/{m.id}").status_code == 200
    assert patch(client, member, m.id, {"participant_ids": []}).status_code == 200
    db.expire_all()
    named = db.get(SpeakerCluster, named.id)
    assert (named.user_id, named.match_score, named.label) == (None, None, "Pembicara 2")  # label tetap, identitas dilepas
    assert as_user(client, other_member).get(f"/api/meetings/{m.id}").status_code == 404


def test_title_and_participants_can_change_together(client, db, member, other_member):
    m = make(db, member, "Lama", T0)
    r = patch(client, member, m.id, {"title": "Baru", "participant_ids": [other_member.id]})
    assert r.status_code == 200 and r.json()["title"] == "Baru"
    assert participant_ids(db, m.id) == {member.id, other_member.id}


def test_the_csrf_token_is_required(client, db, member):
    m = make(db, member, "Judul", T0)
    assert patch(client, member, m.id, {"title": "x"}, headers=False).status_code == 403
