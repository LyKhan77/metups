"""Temuan review S11.1 (kritis): peserta selain pembuat tak boleh mengirim potongan, menyelesaikan, atau mengunggah audio rapat,
karena bisa mengakhiri atau menimpa rekaman pembuat yang sedang berjalan."""

from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import Job, Meeting
from metups.services.meetings import create_meeting

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)
TINY = Path(__file__).parent / "fixtures" / "tiny.wav"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def meeting(db, member, other_member):
    m = create_meeting(db, member, "Sedang direkam", T0, [other_member.id])
    db.commit()
    return m


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def put_chunk(c, meeting_id, n=0, data=b"potongan"):
    return c.put(f"/api/meetings/{meeting_id}/chunks/{n}", content=data, headers={**csrf_headers(c), "Content-Type": "application/octet-stream"})


def test_a_participant_who_is_not_the_creator_cannot_send_chunks(client, meeting, other_member, data_dir):
    r = put_chunk(as_user(client, other_member), meeting.id)
    assert r.status_code == 403 and "pembuat" in r.json()["detail"].lower()
    assert not (data_dir / "audio" / str(meeting.id) / "chunks").exists()


def test_a_participant_who_is_not_the_creator_cannot_overwrite_a_chunk_the_creator_sent(client, meeting, member, other_member, data_dir):
    assert put_chunk(as_user(client, member), meeting.id, 0, b"asli").status_code == 204
    assert put_chunk(as_user(client, other_member), meeting.id, 0, b"timpa").status_code == 403
    assert (data_dir / "audio" / str(meeting.id) / "chunks" / "000000.part").read_bytes() == b"asli"


def test_a_participant_who_is_not_the_creator_cannot_end_the_recording(client, db, meeting, member, other_member):
    put_chunk(as_user(client, member), meeting.id)
    c = as_user(client, other_member)
    assert c.post(f"/api/meetings/{meeting.id}/finish", headers=csrf_headers(c)).status_code == 403
    db.expire_all()
    assert db.get(Meeting, meeting.id).status == "uploading" and db.scalar(select(Job).where(Job.meeting_id == meeting.id)) is None


def test_a_participant_who_is_not_the_creator_cannot_upload_a_file(client, db, meeting, other_member):
    c = as_user(client, other_member)
    r = c.post(f"/api/meetings/{meeting.id}/audio", files={"file": ("a.wav", TINY.read_bytes(), "audio/wav")}, headers=csrf_headers(c))
    assert r.status_code == 403
    db.expire_all()
    assert db.get(Meeting, meeting.id).status == "uploading"


def test_the_creator_and_an_admin_still_can(client, meeting, member, admin):
    assert put_chunk(as_user(client, member), meeting.id, 0).status_code == 204
    assert put_chunk(as_user(client, admin), meeting.id, 1).status_code == 204


def test_a_participant_may_still_read_the_recording_state(client, meeting, member, other_member):
    put_chunk(as_user(client, member), meeting.id)
    r = as_user(client, other_member).get(f"/api/meetings/{meeting.id}/recording")
    assert r.status_code == 200 and r.json()["chunks"] == 1


def test_a_meeting_the_user_cannot_see_is_still_not_found_not_forbidden(client, meeting, db):
    from helpers import make  # noqa: F401  (pastikan 404 mendahului 403)
    from conftest import _make_user

    outsider = _make_user(db, "luar@example.test")
    assert put_chunk(as_user(client, outsider), meeting.id).status_code == 404
