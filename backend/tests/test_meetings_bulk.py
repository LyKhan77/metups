"""S14.5: ekspor dan hapus massal. Memakai jalur yang sama dengan ekspor dan hapus satu rapat."""

import io
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import Job, Meeting
from metups.pipeline.jobs import enqueue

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


def post(client, user, path, body, headers=True):
    c = as_user(client, user)
    return c.post(f"/api/meetings/bulk/{path}", json=body, headers=csrf_headers(c) if headers else {})


def full(db, owner, title, hours=0, **kw):
    return make(db, owner, title, T0.replace(hour=3 + hours), texts=["a", "b"], summary=recap, **kw)


def names(r) -> set[str]:
    return set(zipfile.ZipFile(io.BytesIO(r.content)).namelist())


# --- ekspor -------------------------------------------------------------------------------------

def test_export_zips_one_markdown_file_per_meeting_with_a_recap(client, db, member):
    a, b = full(db, member, "Sprint A"), full(db, member, "Sprint B", hours=1)
    r = post(client, member, "export", {"ids": [a.id, b.id]})
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    assert "attachment" in r.headers["content-disposition"] and r.headers["x-exported-count"] == "2" and r.headers["x-skipped-count"] == "0"
    files = names(r)
    assert len(files) == 2 and all(f.endswith(".md") for f in files)
    body = zipfile.ZipFile(io.BytesIO(r.content)).read(sorted(files)[0]).decode()
    assert "Sprint A" in body and "Rilis digeser ke Jumat." in body


def test_export_skips_meetings_without_a_recap_or_out_of_sight_and_lists_them(client, db, member, other_member):
    ok = full(db, member, "Ada rekap")
    bare = make(db, member, "Tanpa rekap", T0, texts=["a"])
    hidden = full(db, other_member, "Milik orang lain")
    r = post(client, member, "export", {"ids": [ok.id, bare.id, hidden.id, 999_999]})
    assert r.status_code == 200 and (r.headers["x-exported-count"], r.headers["x-skipped-count"]) == ("1", "3")
    files = names(r)
    assert "_dilewati.txt" in files and len(files) == 2
    note = zipfile.ZipFile(io.BytesIO(r.content)).read("_dilewati.txt").decode()
    assert "Tanpa rekap" in note and "belum ada rekap" in note
    assert "Milik orang lain" not in note  # rapat yang tak terlihat tak boleh bocor lewat catatan; hanya id-nya "tidak ditemukan"
    assert str(hidden.id) in note and "tidak ditemukan" in note


def test_export_filenames_stay_unique_when_two_meetings_share_title_and_date(client, db, member):
    a, b = full(db, member, "Sama"), full(db, member, "Sama")
    assert len(names(post(client, member, "export", {"ids": [a.id, b.id]}))) == 2


def test_export_with_nothing_exportable_is_not_found_with_a_message(client, db, member):
    bare = make(db, member, "Tanpa rekap", T0)
    r = post(client, member, "export", {"ids": [bare.id]})
    assert r.status_code == 404 and "rekap" in r.json()["detail"]


@pytest.mark.parametrize("ids", [[], list(range(1, 202))])
def test_the_id_list_must_have_between_one_and_two_hundred_entries(client, member, ids):
    assert post(client, member, "export", {"ids": ids}).status_code == 422
    assert post(client, member, "delete", {"ids": ids, "confirm_count": len(ids)}).status_code == 422


def test_duplicate_ids_are_exported_once(client, db, member):
    a = full(db, member, "Sekali")
    r = post(client, member, "export", {"ids": [a.id, a.id, a.id]})
    assert r.headers["x-exported-count"] == "1"


def test_export_requires_csrf(client, db, member):
    a = full(db, member, "Sekali")
    assert post(client, member, "export", {"ids": [a.id]}, headers=False).status_code == 403


# --- hapus --------------------------------------------------------------------------------------

def lay_audio(root: Path, meeting_id: int) -> Path:
    d = root / "audio" / str(meeting_id)
    d.mkdir(parents=True)
    (d / "original.rec").write_bytes(b"x")
    return d


def test_bulk_delete_removes_what_the_user_may_and_reports_the_rest(client, db, member, other_member, data_dir):
    mine1, mine2 = full(db, member, "Milikku 1"), full(db, member, "Milikku 2")
    theirs = full(db, other_member, "Milik lain", participants=[member])  # terlihat, tetapi bukan pembuat
    busy = full(db, member, "Sedang jalan")
    enqueue(db, busy.id)
    dirs = {m.id: lay_audio(data_dir, m.id) for m in (mine1, mine2, theirs, busy)}
    ids = [mine1.id, mine2.id, theirs.id, busy.id, 999_999]
    r = post(client, member, "delete", {"ids": ids, "confirm_count": 5})
    assert r.status_code == 200
    out = r.json()
    assert sorted(out["deleted"]) == sorted([mine1.id, mine2.id])
    reasons = {s["id"]: s["reason"] for s in out["skipped"]}
    assert set(reasons) == {theirs.id, busy.id, 999_999}
    assert "pembuat" in reasons[theirs.id] and "diproses" in reasons[busy.id] and "tidak ditemukan" in reasons[999_999]
    db.expire_all()
    assert [db.get(Meeting, i) is None for i in (mine1.id, mine2.id)] == [True, True]
    assert all(db.get(Meeting, i) is not None for i in (theirs.id, busy.id))
    assert not dirs[mine1.id].exists() and not dirs[mine2.id].exists() and dirs[theirs.id].exists() and dirs[busy.id].exists()


def test_the_typed_count_must_match_the_number_of_distinct_ids_and_otherwise_nothing_is_deleted(client, db, member):
    a, b = full(db, member, "A"), full(db, member, "B")
    assert post(client, member, "delete", {"ids": [a.id, b.id], "confirm_count": 1}).status_code == 422
    assert post(client, member, "delete", {"ids": [a.id, b.id]}).status_code == 422
    db.expire_all()
    assert db.get(Meeting, a.id) is not None and db.get(Meeting, b.id) is not None
    assert post(client, member, "delete", {"ids": [a.id, a.id, b.id], "confirm_count": 2}).status_code == 200  # duplikat tak dihitung


def test_bulk_delete_is_confirmed_by_the_count_not_by_typing_every_title(client, db, member):
    m = full(db, member, "Judul panjang yang tak perlu diketik")
    assert post(client, member, "delete", {"ids": [m.id], "confirm_count": 1}).json()["deleted"] == [m.id]  # konfirmasi massal = jumlah


def test_an_admin_may_bulk_delete_other_peoples_meetings(client, db, admin, member):
    m = full(db, member, "Milik member")
    assert post(client, admin, "delete", {"ids": [m.id], "confirm_count": 1}).json()["deleted"] == [m.id]


def test_a_failed_meeting_with_a_failed_job_can_be_bulk_deleted(client, db, member):
    m = full(db, member, "Gagal")
    m.status = "failed"
    job = enqueue(db, m.id)
    job.state = "failed"
    db.flush()
    assert post(client, member, "delete", {"ids": [m.id], "confirm_count": 1}).json()["deleted"] == [m.id]
    assert db.scalar(select(Job).where(Job.meeting_id == m.id)) is None


def test_bulk_delete_requires_csrf(client, db, member):
    m = full(db, member, "Judul")
    assert post(client, member, "delete", {"ids": [m.id], "confirm_count": 1}, headers=False).status_code == 403
    assert db.get(Meeting, m.id) is not None
