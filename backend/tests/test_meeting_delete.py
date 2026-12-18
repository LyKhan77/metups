"""S14.2: DELETE /api/meetings/{id}: hapus permanen (baris basis data dan berkas di disk). Hanya pembuat atau admin."""

from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap
from sqlalchemy import func, select

from metups.config import get_settings
from metups.db.models import ActionItem, Job, Meeting, MeetingParticipant, Segment, SpeakerCluster, Summary
from metups.pipeline.jobs import enqueue

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)
CHILDREN = (Segment, SpeakerCluster, Summary, ActionItem, MeetingParticipant, Job)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def delete(client, user, meeting_id, body=None, headers=True):
    c = as_user(client, user)
    return c.request("DELETE", f"/api/meetings/{meeting_id}", json=body, headers=csrf_headers(c) if headers else {})


def full(db, owner, title="Rapat penuh", **kw):
    """Rapat dengan segmen, klaster, rekap, tugas, peserta dan satu job selesai."""
    m = make(db, owner, title, T0, texts=["a", "b"], summary=recap, items=[("Kirim notulen", None, None, False, [0])], **kw)
    job = enqueue(db, m.id)
    job.state = "done"
    db.flush()
    return m


def rows(db, meeting_id) -> dict[str, int]:
    db.expire_all()
    return {t.__tablename__: db.scalar(select(func.count()).select_from(t).where(t.meeting_id == meeting_id)) for t in CHILDREN}


def lay_files(root: Path, meeting_id: int) -> tuple[Path, Path]:
    audio, work = root / "audio" / str(meeting_id), root / "work" / str(meeting_id)
    (audio / "chunks").mkdir(parents=True)
    (audio / "original.rec").write_bytes(b"audio")
    (audio / "chunks" / "000000.part").write_bytes(b"x")
    work.mkdir(parents=True)
    (work / "asr.json").write_text("[]")
    return audio, work


def test_the_creator_deletes_everything_about_the_meeting_and_nothing_else(client, db, member, other_member, data_dir):
    keep = full(db, member, "Tetap ada", participants=[other_member])
    gone = full(db, member, "Akan dihapus", participants=[other_member])
    assert all(n >= 1 for n in rows(db, gone.id).values())
    gone_audio, gone_work = lay_files(data_dir, gone.id)
    keep_audio, keep_work = lay_files(data_dir, keep.id)
    r = delete(client, member, gone.id, {"confirm_title": "Akan dihapus"})
    assert r.status_code == 204
    assert rows(db, gone.id) == dict.fromkeys(rows(db, gone.id), 0)
    assert db.get(Meeting, gone.id) is None
    assert not gone_audio.exists() and not gone_work.exists()
    assert all(n >= 1 for n in rows(db, keep.id).values()) and keep_audio.exists() and keep_work.exists()  # rapat lain utuh
    assert as_user(client, member).get(f"/api/meetings/{gone.id}").status_code == 404


def test_the_title_must_be_typed_exactly_and_a_wrong_one_removes_nothing(client, db, member, data_dir):
    m = full(db, member, "Sprint Planning")
    audio, _ = lay_files(data_dir, m.id)
    for body in ({"confirm_title": "sprint planning"}, {"confirm_title": "Sprint"}, {"confirm_title": ""}, {}, None):
        assert delete(client, member, m.id, body).status_code == 422, body
    assert db.get(Meeting, m.id) is not None and audio.exists() and all(n >= 1 for n in rows(db, m.id).values())


def test_surrounding_spaces_in_the_typed_title_are_forgiven(client, db, member):
    m = full(db, member, "Sprint Planning")
    assert delete(client, member, m.id, {"confirm_title": "  Sprint Planning "}).status_code == 204


def test_an_interrupted_recording_can_be_discarded_without_typing_the_title(client, db, member, data_dir):
    m = make(db, member, "Terputus", T0)
    m.status = "uploading"
    db.flush()
    audio, _ = lay_files(data_dir, m.id)
    assert delete(client, member, m.id).status_code == 204
    assert db.get(Meeting, m.id) is None and not audio.exists()


@pytest.mark.parametrize("state", ["queued", "running"])
def test_a_meeting_with_an_active_job_cannot_be_deleted(client, db, member, data_dir, state):
    m = full(db, member, "Sedang jalan")
    job = db.scalar(select(Job).where(Job.meeting_id == m.id))
    job.state = state
    db.flush()
    audio, _ = lay_files(data_dir, m.id)
    r = delete(client, member, m.id, {"confirm_title": "Sedang jalan"})
    assert r.status_code == 409 and "diproses" in r.json()["detail"]
    assert db.get(Meeting, m.id) is not None and audio.exists()


def test_a_failed_meeting_can_be_deleted(client, db, member):
    m = full(db, member, "Gagal")
    m.status = "failed"
    db.scalar(select(Job).where(Job.meeting_id == m.id)).state = "failed"
    db.flush()
    assert delete(client, member, m.id, {"confirm_title": "Gagal"}).status_code == 204


def test_a_participant_who_is_not_the_creator_may_not_delete_but_an_admin_may(client, db, member, other_member, admin):
    m = full(db, member, "Milik member", participants=[other_member])
    assert delete(client, other_member, m.id, {"confirm_title": "Milik member"}).status_code == 403
    assert db.get(Meeting, m.id) is not None
    assert delete(client, admin, m.id, {"confirm_title": "Milik member"}).status_code == 204


def test_a_meeting_the_user_cannot_see_is_not_found(client, db, member, other_member):
    m = full(db, member, "Rahasia")
    assert delete(client, other_member, m.id, {"confirm_title": "Rahasia"}).status_code == 404


def test_the_csrf_token_is_required(client, db, member):
    m = full(db, member, "Judul")
    assert delete(client, member, m.id, {"confirm_title": "Judul"}, headers=False).status_code == 403
    assert db.get(Meeting, m.id) is not None


def test_missing_files_do_not_make_the_delete_fail(client, db, member):
    m = full(db, member, "Tanpa berkas")  # belum ada folder audio/work sama sekali
    assert delete(client, member, m.id, {"confirm_title": "Tanpa berkas"}).status_code == 204
