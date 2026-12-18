from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import func, select

from metups.config import get_settings
from metups.db.models import Job, Meeting
from metups.errors import Conflict, InvalidAudio
from metups.services import audio as audio_svc
from metups.services.audio import ChunkStore, validate_audio
from metups.services.meetings import create_meeting

FIXTURES = Path(__file__).parent / "fixtures"
from datetime import UTC, datetime  # noqa: E402

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    """Setiap tes menyimpan audio di folder sementara sendiri."""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def owner(member):
    return member


@pytest.fixture
def meeting(db, owner):
    return create_meeting(db, owner, "Rapat audio", NOW, [])


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def upload(client, user, meeting, name="tiny.wav", content=None):
    c = as_user(client, user)
    data = content if content is not None else (FIXTURES / name).read_bytes()
    return c.post(f"/api/meetings/{meeting.id}/audio", files={"file": (name, data)}, headers=csrf_headers(c))


def put_chunks(client, user, meeting, order, whole=None):
    """Potong tiny.wav jadi 3 bagian dan kirim menurut `order` (nomor potongan)."""
    c = as_user(client, user)
    raw = whole if whole is not None else (FIXTURES / "tiny.wav").read_bytes()
    size = len(raw) // 3 + 1
    parts = [raw[i : i + size] for i in range(0, len(raw), size)]
    for n in order:
        r = c.put(f"/api/meetings/{meeting.id}/chunks/{n}", content=parts[n], headers={**csrf_headers(c), "Content-Type": "application/octet-stream"})
        assert r.status_code == 204, r.text
    return c


def finish(c, meeting):
    return c.post(f"/api/meetings/{meeting.id}/finish", headers=csrf_headers(c))


def job_count(db, meeting) -> int:
    return db.scalar(select(func.count()).select_from(Job).where(Job.meeting_id == meeting.id))


# --- validasi unggahan -----------------------------------------------------------------

def test_upload_rejects_non_audio(client, db, owner, meeting):
    r = upload(client, owner, meeting, "notaudio.txt")
    assert r.status_code == 422 and "audio" in r.json()["detail"].lower()
    assert job_count(db, meeting) == 0
    db.refresh(meeting)
    assert meeting.status == "uploading" and meeting.audio_path is None


def test_upload_rejects_empty_file(client, db, owner, meeting):
    assert upload(client, owner, meeting, "empty.wav").status_code == 422
    assert job_count(db, meeting) == 0


def test_upload_rejects_audio_with_no_samples(client, db, owner, meeting):
    r = upload(client, owner, meeting, "silent_zero_frames.wav")
    assert r.status_code == 422 and "kosong" in r.json()["detail"].lower()


def test_upload_rejects_playlist_pretending_to_be_audio(client, db, owner, meeting):
    """Daftar putar HLS yang menunjuk berkas lokal tidak boleh diproses ffmpeg/ffprobe."""
    r = upload(client, owner, meeting, "evil.m3u8")
    assert r.status_code == 422 and job_count(db, meeting) == 0
    db.refresh(meeting)
    assert meeting.audio_path is None


def test_client_supplied_extension_does_not_change_how_the_file_is_probed(client, db, owner, meeting, data_dir):
    assert upload(client, owner, meeting, "evil.m3u8").status_code == 422
    assert not list((data_dir / "audio").rglob("original*"))  # berkas yang ditolak dihapus


def test_upload_rejects_over_max_duration(client, db, owner, meeting, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_meeting_hours", 0.00001)
    r = upload(client, owner, meeting, "tiny.wav")
    assert r.status_code == 422 and "terlalu panjang" in r.json()["detail"].lower()
    assert job_count(db, meeting) == 0


def test_upload_rejects_oversized_file_without_keeping_it(client, db, owner, meeting, monkeypatch, data_dir):
    monkeypatch.setattr(get_settings(), "max_upload_mb", 0)
    r = upload(client, owner, meeting, "tiny.wav")
    assert r.status_code == 413 and job_count(db, meeting) == 0
    assert not list((data_dir / "audio").rglob("original*"))


# --- unggahan berhasil -----------------------------------------------------------------

def test_upload_ok_creates_job_and_queues_meeting(client, db, owner, meeting, data_dir):
    r = upload(client, owner, meeting, "tiny.wav")
    assert r.status_code == 202 and job_count(db, meeting) == 1
    db.refresh(meeting)
    assert meeting.status == "queued" and meeting.duration_s == pytest.approx(0.5, abs=0.05) and meeting.audio_mime == "audio/wav"
    assert (data_dir / meeting.audio_path).is_file() and meeting.audio_path.startswith(f"audio/{meeting.id}/original")
    assert r.json() == {"meeting_id": meeting.id, "job_id": db.scalar(select(Job.id).where(Job.meeting_id == meeting.id)), "status": "queued"}


def test_client_filename_cannot_escape_the_meeting_folder(client, db, owner, meeting, data_dir):
    c = as_user(client, owner)
    r = c.post(
        f"/api/meetings/{meeting.id}/audio",
        files={"file": ("../../../evil.wav", (FIXTURES / "tiny.wav").read_bytes())},
        headers=csrf_headers(c),
    )
    assert r.status_code == 202
    db.refresh(meeting)
    assert meeting.audio_path == f"audio/{meeting.id}/original.bin"
    assert not (data_dir.parent / "evil.wav").exists()


def test_admin_may_upload_to_any_meeting(client, db, admin, meeting):
    assert upload(client, admin, meeting, "tiny.wav").status_code == 202


def test_non_participant_cannot_upload(client, db, other_member, meeting):
    assert upload(client, other_member, meeting, "tiny.wav").status_code == 404
    assert job_count(db, meeting) == 0


def test_upload_requires_login_and_csrf(client, owner, meeting):
    raw = (FIXTURES / "tiny.wav").read_bytes()
    assert client.post(f"/api/meetings/{meeting.id}/audio", files={"file": ("a.wav", raw)}).status_code == 401
    c = as_user(client, owner)
    assert c.post(f"/api/meetings/{meeting.id}/audio", files={"file": ("a.wav", raw)}).status_code == 403


def test_second_upload_is_refused_and_leaves_one_job(client, db, owner, meeting):
    assert upload(client, owner, meeting, "tiny.wav").status_code == 202
    assert upload(client, owner, meeting, "tiny.wav").status_code == 409
    assert job_count(db, meeting) == 1


# --- rekam per potongan -----------------------------------------------------------------

def test_chunks_out_of_order_and_duplicate(client, db, owner, meeting):
    c = put_chunks(client, owner, meeting, order=[2, 0, 1, 1])
    r = finish(c, meeting)
    assert r.status_code == 202 and job_count(db, meeting) == 1
    db.refresh(meeting)
    assert meeting.status == "queued" and meeting.duration_s == pytest.approx(0.5, abs=0.05)


def test_finish_with_missing_chunk_is_conflict_and_keeps_chunks(client, db, owner, meeting):
    c = put_chunks(client, owner, meeting, order=[0, 2])
    r = finish(c, meeting)
    assert r.status_code == 409 and "1" in r.json()["detail"]  # menyebut potongan yang hilang
    assert job_count(db, meeting) == 0
    put_chunks(client, owner, meeting, order=[1])  # klien menyusul mengirim
    assert finish(as_user(client, owner), meeting).status_code == 202


def test_finish_without_any_chunk_is_conflict(client, db, owner, meeting):
    assert finish(as_user(client, owner), meeting).status_code == 409


def test_finish_with_unplayable_chunks_is_rejected_and_makes_no_job(client, db, owner, meeting):
    c = put_chunks(client, owner, meeting, order=[0, 1, 2], whole=b"x" * 3000)
    assert finish(c, meeting).status_code == 422
    assert job_count(db, meeting) == 0
    db.refresh(meeting)
    assert meeting.status == "uploading" and meeting.audio_path is None


def test_chunks_are_refused_once_the_meeting_is_queued(client, db, owner, meeting):
    c = put_chunks(client, owner, meeting, order=[0, 1, 2])
    assert finish(c, meeting).status_code == 202
    r = c.put(f"/api/meetings/{meeting.id}/chunks/3", content=b"zz", headers=csrf_headers(c))
    assert r.status_code == 409
    assert finish(c, meeting).status_code == 409


def test_non_participant_cannot_send_chunks_or_finish(client, owner, other_member, meeting):
    c = as_user(client, other_member)
    assert c.put(f"/api/meetings/{meeting.id}/chunks/0", content=b"zz", headers=csrf_headers(c)).status_code == 404
    assert finish(c, meeting).status_code == 404


@pytest.mark.parametrize("n", [-1, 20001])
def test_chunk_number_must_be_in_range(client, owner, meeting, n):
    c = as_user(client, owner)
    assert c.put(f"/api/meetings/{meeting.id}/chunks/{n}", content=b"zz", headers=csrf_headers(c)).status_code == 422


def test_oversized_chunk_is_refused(client, owner, meeting, monkeypatch):
    monkeypatch.setattr(audio_svc, "MAX_CHUNK_BYTES", 10)
    c = as_user(client, owner)
    assert c.put(f"/api/meetings/{meeting.id}/chunks/0", content=b"x" * 11, headers=csrf_headers(c)).status_code == 413


def test_empty_chunk_is_refused(client, owner, meeting):
    c = as_user(client, owner)
    assert c.put(f"/api/meetings/{meeting.id}/chunks/0", content=b"", headers=csrf_headers(c)).status_code == 422


# --- unit: ChunkStore dan validate_audio ---------------------------------------------------

def test_chunkstore_assembles_in_numeric_order(tmp_path):
    s = ChunkStore(tmp_path)
    for n, data in [(10, b"K"), (2, b"B"), (0, b"A"), (1, b"x")] + [(i, b"-") for i in range(3, 10)]:
        s.put(n, data)
    s.put(1, b"y")  # menimpa duplikat, bukan menambah
    assert s.assemble().read_bytes() == b"AyB" + b"-" * 7 + b"K"


def test_chunkstore_gap_raises_conflict_naming_the_gap(tmp_path):
    s = ChunkStore(tmp_path)
    s.put(0, b"a"); s.put(3, b"d")
    with pytest.raises(Conflict, match="1, 2"):
        s.assemble()


def test_chunkstore_leaves_no_temp_files(tmp_path):
    s = ChunkStore(tmp_path)
    s.put(0, b"a")
    assert [p.suffix for p in (tmp_path / "chunks").iterdir()] == [".part"]


def test_validate_audio_only_accepts_listed_container_formats():
    """AIFF berisi audio sah dan dikenali ffprobe, tetapi bukan format yang kita izinkan: hanya allowlist yang menolaknya."""
    with pytest.raises(InvalidAudio, match="bukan audio yang bisa dibaca"):
        validate_audio(FIXTURES / "tiny.aiff", max_hours=3)


def test_validate_audio_reports_duration_and_codec():
    info = validate_audio(FIXTURES / "tiny.wav", max_hours=3)
    assert info.duration_s == pytest.approx(0.5, abs=0.05) and info.codec == "pcm_s16le" and info.mime == "audio/wav"


@pytest.mark.parametrize("name", ["notaudio.txt", "empty.wav", "silent_zero_frames.wav", "evil.m3u8"])
def test_validate_audio_rejects_bad_files(name):
    with pytest.raises(InvalidAudio):
        validate_audio(FIXTURES / name, max_hours=3)


def test_every_meeting_row_count_unchanged_by_failed_upload(client, db, owner, meeting):
    before = db.scalar(select(func.count()).select_from(Meeting))
    upload(client, owner, meeting, "notaudio.txt")
    assert db.scalar(select(func.count()).select_from(Meeting)) == before
