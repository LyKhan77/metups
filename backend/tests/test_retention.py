import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import AppSetting, Meeting, Segment, Summary, User
from metups.errors import InvalidInput
from metups.services import retention as retention_mod
from metups.services.health import record_heartbeat, worker_last_seen
from metups.services.meetings import create_meeting
from metups.services.retention import purge_expired_audio
from metups.services.settings import DEFAULT_AUDIO_DAYS, get_retention_days, save_retention_days
from metups.worker import sweep_retention

NOW = datetime(2026, 12, 15, 3, 0, tzinfo=UTC)
DAY = timedelta(days=1)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def meeting_with_audio(db, owner, age: timedelta, *, status="done", title="Rapat", write=True) -> Meeting:
    m = create_meeting(db, owner, title, NOW - age, [])
    m.status = status
    m.created_at = NOW - age
    folder = get_settings().data_dir / "audio" / str(m.id)
    if write:
        folder.mkdir(parents=True)
        (folder / "original.bin").write_bytes(b"x" * 1024)
        (folder / "chunk-0001.part").write_bytes(b"y" * 10)
    m.audio_path = str(folder / "original.bin")
    db.flush()
    return m


def folder_of(m: Meeting) -> Path:
    return get_settings().data_dir / "audio" / str(m.id)


# --- purge_expired_audio ------------------------------------------------------------------------

def test_purge_deletes_only_expired(db, member):
    old = meeting_with_audio(db, member, 100 * DAY, title="Lama")
    new = meeting_with_audio(db, member, 10 * DAY, title="Baru")
    assert purge_expired_audio(db, NOW, 90) == 1
    assert old.audio_deleted_at == NOW and not folder_of(old).exists()
    assert new.audio_deleted_at is None and (folder_of(new) / "original.bin").exists()


def test_the_boundary_is_strictly_older_than_the_limit(db, member):
    exact = meeting_with_audio(db, member, 90 * DAY, title="Tepat")
    over = meeting_with_audio(db, member, 90 * DAY + timedelta(seconds=1), title="Lewat")
    assert purge_expired_audio(db, NOW, 90) == 1
    assert exact.audio_deleted_at is None and over.audio_deleted_at == NOW


def test_purge_none_keeps_everything(db, member):
    old = meeting_with_audio(db, member, 1000 * DAY)
    assert purge_expired_audio(db, NOW, None) == 0
    assert old.audio_deleted_at is None and folder_of(old).exists()


def test_transcript_and_summary_survive_purge(db, member):
    m = make(db, member, "Sinkron", NOW - 200 * DAY, ["Kita rilis Jumat", "Setuju"], summary=recap)
    m.created_at = NOW - 200 * DAY
    folder_of(m).mkdir(parents=True)
    (folder_of(m) / "original.bin").write_bytes(b"x")
    m.audio_path = str(folder_of(m) / "original.bin")
    db.flush()
    assert purge_expired_audio(db, NOW, 90) == 1
    assert db.scalar(select(Segment.id).where(Segment.meeting_id == m.id).limit(1)) is not None
    assert db.scalar(select(Summary.meeting_id).where(Summary.meeting_id == m.id)) == m.id


def test_a_second_run_does_nothing_and_keeps_the_first_timestamp(db, member):
    m = meeting_with_audio(db, member, 100 * DAY)
    purge_expired_audio(db, NOW, 90)
    assert purge_expired_audio(db, NOW + DAY, 90) == 0
    assert m.audio_deleted_at == NOW


@pytest.mark.parametrize("status", ["uploading", "queued", "processing"])
def test_meetings_still_being_handled_keep_their_audio_whatever_their_age(db, member, status):
    m = meeting_with_audio(db, member, 500 * DAY, status=status)
    assert purge_expired_audio(db, NOW, 0) == 0 and purge_expired_audio(db, NOW, 30) == 0
    assert m.audio_deleted_at is None and folder_of(m).exists()


def test_old_failed_meetings_are_purged_after_the_limit_but_not_by_the_immediate_setting(db, member):
    failed = meeting_with_audio(db, member, 100 * DAY, status="failed")
    assert purge_expired_audio(db, NOW, 0) == 0  # gagal belum tentu selesai dibaca: tak dihapus "segera"
    assert failed.audio_deleted_at is None
    assert purge_expired_audio(db, NOW, 90) == 1


def test_zero_days_means_right_after_the_transcript_is_done(db, member):
    done = meeting_with_audio(db, member, timedelta(minutes=1), title="Baru selesai")
    assert purge_expired_audio(db, NOW, 0) == 1
    assert done.audio_deleted_at == NOW and not folder_of(done).exists()


def test_meetings_without_audio_are_ignored(db, member):
    m = create_meeting(db, member, "Tanpa audio", NOW - 500 * DAY, [])
    m.status, m.created_at = "done", NOW - 500 * DAY
    db.flush()
    assert purge_expired_audio(db, NOW, 90) == 0
    assert m.audio_deleted_at is None


def test_audio_that_is_already_missing_on_disk_is_still_marked_deleted(db, member):
    m = meeting_with_audio(db, member, 100 * DAY, write=False)
    assert purge_expired_audio(db, NOW, 90) == 1 and m.audio_deleted_at == NOW


def test_a_folder_that_cannot_be_removed_is_retried_later_and_does_not_stop_the_others(db, member, monkeypatch):
    stuck = meeting_with_audio(db, member, 100 * DAY, title="Macet")
    fine = meeting_with_audio(db, member, 100 * DAY, title="Lancar")
    real = shutil.rmtree

    def flaky(path, *a, **k):
        if str(stuck.id) == Path(path).name:
            raise PermissionError("dipakai proses lain")
        return real(path, *a, **k)

    monkeypatch.setattr(retention_mod.shutil, "rmtree", flaky)
    assert purge_expired_audio(db, NOW, 90) == 1
    assert stuck.audio_deleted_at is None and folder_of(stuck).exists()  # dicoba lagi pada putaran berikutnya
    assert fine.audio_deleted_at == NOW and not folder_of(fine).exists()


def test_only_the_meetings_own_folder_is_removed(db, member, data_dir):
    m = meeting_with_audio(db, member, 100 * DAY)
    sibling = data_dir / "audio" / "999999"
    sibling.mkdir(parents=True)
    (sibling / "original.bin").write_bytes(b"z")
    purge_expired_audio(db, NOW, 90)
    assert sibling.exists() and not folder_of(m).exists()


@pytest.mark.parametrize("bad", [-1, 3651])
def test_an_absurd_limit_is_refused_instead_of_deleting_everything(db, member, bad):
    meeting_with_audio(db, member, 100 * DAY)
    with pytest.raises(ValueError):
        purge_expired_audio(db, NOW, bad)


def test_audio_gone_returns_410_but_the_meeting_page_still_loads(client, db, member):
    m = meeting_with_audio(db, member, 100 * DAY)
    purge_expired_audio(db, NOW, 90)
    c = TestClient(client.app)
    assert login(c, member).status_code == 200
    assert c.get(f"/api/meetings/{m.id}/audio").status_code == 410
    body = c.get(f"/api/meetings/{m.id}").json()
    assert body["meeting"]["has_audio"] is False and body["meeting"]["audio_deleted_at"] is not None


# --- pengaturan retensi --------------------------------------------------------------------------

def test_the_default_is_ninety_days(db):
    assert DEFAULT_AUDIO_DAYS == 90 and get_retention_days(db) == 90


@pytest.mark.parametrize("days", [0, 30, 90, 180, 3650, None])
def test_retention_round_trips_including_forever(db, days):
    save_retention_days(db, days)
    assert get_retention_days(db) == days


def test_forever_is_stored_as_forever_not_as_the_default(db):
    save_retention_days(db, None)
    assert db.get(AppSetting, "retention").value == {"audio_days": None}
    assert get_retention_days(db) is None


@pytest.mark.parametrize("bad", [-1, 3651, True, 1.5, "30"])
def test_bad_retention_values_are_refused(db, bad):
    with pytest.raises(InvalidInput):
        save_retention_days(db, bad)
    assert get_retention_days(db) == 90


# --- API admin -------------------------------------------------------------------------------------

def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def put(c, body):
    return c.put("/api/admin/settings", json=body, headers=csrf_headers(c))


def test_settings_show_the_retention_next_to_the_llm(client, admin):
    body = as_user(client, admin).get("/api/admin/settings").json()
    assert body["retention"] == {"audio_days": 90} and "llm" in body


def test_retention_can_be_changed_alone_and_leaves_the_llm_untouched(client, admin):
    c = as_user(client, admin)
    before = c.get("/api/admin/settings").json()["llm"]
    r = put(c, {"retention": {"audio_days": 30}})
    assert r.status_code == 200 and r.json()["retention"] == {"audio_days": 30} and r.json()["llm"] == before


def test_forever_is_a_null_not_a_missing_field(client, admin):
    c = as_user(client, admin)
    assert put(c, {"retention": {"audio_days": None}}).json()["retention"] == {"audio_days": None}
    assert c.get("/api/admin/settings").json()["retention"] == {"audio_days": None}


def test_saving_the_llm_alone_leaves_the_retention_untouched(client, admin):
    c = as_user(client, admin)
    put(c, {"retention": {"audio_days": 180}})
    r = put(c, {"llm": {"base_url": "http://192.168.1.20:8080/v1", "model": "m", "api_key": None, "confirm_external": False}})
    assert r.status_code == 200 and r.json()["retention"] == {"audio_days": 180}


def test_an_empty_update_and_a_bad_value_are_refused_with_a_reason(client, admin):
    c = as_user(client, admin)
    assert put(c, {}).status_code == 422
    r = put(c, {"retention": {"audio_days": -5}})
    assert r.status_code == 422 and "retensi" in r.json()["detail"].lower()
    assert put(c, {"retention": {}}).status_code == 422


def test_members_cannot_change_retention(client, member):
    assert put(as_user(client, member), {"retention": {"audio_days": 1}}).status_code == 403


# --- worker ------------------------------------------------------------------------------------------------

def test_the_worker_sweep_uses_the_saved_setting_and_commits(db_factory):
    s = db_factory()
    owner = User(email="w@example.test", name="W", password_hash="x", role="member")
    s.add(owner)
    s.flush()
    m = meeting_with_audio(s, owner, 100 * DAY)
    save_retention_days(s, 90)
    s.commit()
    assert sweep_retention(db_factory, NOW) == 1
    assert db_factory().get(Meeting, m.id).audio_deleted_at == NOW  # sesi lain melihatnya: sudah di-commit
    assert not folder_of(m).exists()


def test_the_worker_sweep_keeps_everything_when_the_setting_is_forever(db_factory):
    s = db_factory()
    owner = User(email="w2@example.test", name="W", password_hash="x", role="member")
    s.add(owner)
    s.flush()
    m = meeting_with_audio(s, owner, 1000 * DAY)
    save_retention_days(s, None)
    s.commit()
    assert sweep_retention(db_factory, NOW) == 0 and folder_of(m).exists()


def test_the_worker_sweep_with_the_default_setting_applies_ninety_days(db_factory):
    s = db_factory()
    owner = User(email="w3@example.test", name="W", password_hash="x", role="member")
    s.add(owner)
    s.flush()
    m = meeting_with_audio(s, owner, 100 * DAY)
    s.commit()  # tanpa pengaturan tersimpan
    assert sweep_retention(db_factory, NOW) == 1


# --- denyut worker dan kesehatan sistem -------------------------------------------------------------------------

def test_heartbeat_round_trip(db):
    assert worker_last_seen(db) is None
    record_heartbeat(db, NOW)
    assert worker_last_seen(db) == NOW
    record_heartbeat(db, NOW + timedelta(seconds=30))
    assert worker_last_seen(db) == NOW + timedelta(seconds=30)


def test_health_is_for_admins_only(client, member):
    assert client.get("/api/admin/health").status_code == 401
    assert as_user(client, member).get("/api/admin/health").status_code == 403


def test_health_report_shape_and_audio_usage(client, db, admin, data_dir):
    folder = data_dir / "audio" / "1"
    folder.mkdir(parents=True)
    (folder / "a.bin").write_bytes(b"x" * 3000)
    (folder / "b.bin").write_bytes(b"y" * 500)
    body = as_user(client, admin).get("/api/admin/health").json()
    assert body["db"] == "ok" and body["worker_last_seen"] is None
    assert body["llm"] == {"configured": False, "is_local": None}
    assert body["audio_used_bytes"] == 3500
    assert 0 < body["disk_free_gb"] <= body["disk_total_gb"]


def test_health_without_any_audio_folder_reports_zero(client, admin):
    assert as_user(client, admin).get("/api/admin/health").json()["audio_used_bytes"] == 0


def test_health_shows_when_the_worker_was_last_seen(client, db, admin):
    record_heartbeat(db, NOW)
    assert datetime.fromisoformat(as_user(client, admin).get("/api/admin/health").json()["worker_last_seen"]) == NOW


def test_health_reports_a_configured_llm_without_revealing_its_address(client, admin):
    c = as_user(client, admin)
    put(c, {"llm": {"base_url": "http://192.168.1.20:8080/v1", "model": "m", "api_key": "kunci-rahasia", "confirm_external": False}})
    body = c.get("/api/admin/health").json()
    assert body["llm"] == {"configured": True, "is_local": True}
    assert "192.168" not in str(body) and "kunci-rahasia" not in str(body)


def test_purge_also_removes_the_leftover_workdir_of_a_failed_meeting(db, member):
    # Temuan review S11.1: job gagal meninggalkan work/<id>/audio.wav (seluruh rapat, terdekode) yang tak pernah dibersihkan.
    failed = meeting_with_audio(db, member, 100 * DAY, status="failed", title="Gagal")
    fresh = meeting_with_audio(db, member, 10 * DAY, title="Baru")
    work = {m.id: get_settings().data_dir / "work" / str(m.id) for m in (failed, fresh)}
    for path in work.values():
        path.mkdir(parents=True)
        (path / "audio.wav").write_bytes(b"w" * 100)
    assert purge_expired_audio(db, NOW, 90) == 1
    assert not folder_of(failed).exists() and not work[failed.id].exists()
    assert work[fresh.id].exists()  # rapat yang tak dibersihkan tak disentuh
