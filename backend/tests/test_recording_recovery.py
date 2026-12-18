"""S14.4: pemulihan rekaman terputus di server: status potongan dan sambungan sesi rekaman baru."""

import subprocess
import wave
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import Job, Meeting
from metups.pipeline.stages import ConvertStage, StageContext
from metups.services.meetings import create_meeting

T0 = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def webm(tmp_path: Path, seconds: float, hz: int = 440) -> bytes:
    """Satu sesi rekaman WebM/Opus utuh, seperti keluaran satu MediaRecorder."""
    out = tmp_path / f"s{seconds}-{hz}.webm"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={hz}:duration={seconds}", "-c:a", "libopus", str(out)], check=True)
    return out.read_bytes()


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def put(c, meeting_id, n, data: bytes):
    r = c.put(f"/api/meetings/{meeting_id}/chunks/{n}", content=data, headers={**csrf_headers(c), "Content-Type": "application/octet-stream"})
    assert r.status_code == 204, r.text


@pytest.fixture
def meeting(db, member):
    m = create_meeting(db, member, "Rekaman terputus", T0, [])
    db.commit()
    assert m.status == "uploading"
    return m


def state(c, meeting_id):
    return c.get(f"/api/meetings/{meeting_id}/recording")


def test_state_reports_chunks_bytes_next_number_and_the_stored_seconds(client, member, meeting, tmp_path):
    data = webm(tmp_path, 3)
    half = len(data) // 2
    c = as_user(client, member)
    put(c, meeting.id, 0, data[:half])
    put(c, meeting.id, 1, data[half:])
    body = state(c, meeting.id).json()
    assert (body["chunks"], body["bytes"], body["next_chunk"], body["missing"]) == (2, len(data), 2, [])
    assert body["stored_seconds"] == pytest.approx(3.0, abs=0.3)
    assert datetime.fromisoformat(body["last_received_at"]).tzinfo is not None
    assert 0 <= body["idle_s"] < 30  # detik sejak potongan terakhir menurut jam server, bukan jam peramban (selisih jam)


def test_no_chunks_yet_gives_zeros_and_no_seconds(client, member, meeting):
    body = state(as_user(client, member), meeting.id).json()
    assert body == {"chunks": 0, "bytes": 0, "next_chunk": 0, "missing": [], "last_received_at": None, "idle_s": None, "stored_seconds": None}


def test_gaps_are_listed_and_the_next_number_follows_the_highest_chunk(client, member, meeting, tmp_path):
    data = webm(tmp_path, 3)
    c = as_user(client, member)
    put(c, meeting.id, 0, data[:1000])
    put(c, meeting.id, 3, data[1000:2000])
    body = state(c, meeting.id).json()
    assert (body["chunks"], body["next_chunk"], body["missing"]) == (2, 4, [1, 2])


def test_unreadable_chunks_give_no_seconds_instead_of_an_error(client, member, meeting):
    c = as_user(client, member)
    put(c, meeting.id, 0, b"bukan audio sama sekali")
    r = state(c, meeting.id)
    assert r.status_code == 200 and r.json()["stored_seconds"] is None and r.json()["chunks"] == 1


def test_probing_leaves_no_temporary_file_behind(client, member, meeting, data_dir, tmp_path):
    c = as_user(client, member)
    put(c, meeting.id, 0, webm(tmp_path, 2))
    state(c, meeting.id)
    assert sorted(p.name for p in (data_dir / "audio" / str(meeting.id)).iterdir()) == ["chunks"]


def test_a_meeting_that_no_longer_accepts_audio_is_a_conflict(client, db, member, meeting):
    meeting.status = "queued"
    db.commit()
    assert state(as_user(client, member), meeting.id).status_code == 409


def test_an_invisible_meeting_is_not_found(client, other_member, meeting):
    assert state(as_user(client, other_member), meeting.id).status_code == 404


def test_a_new_recording_session_can_continue_the_numbering_and_both_sessions_are_processed(client, db, member, meeting, data_dir, tmp_path):
    first, second = webm(tmp_path, 3, 440), webm(tmp_path, 2, 880)
    half = len(first) // 2
    c = as_user(client, member)
    put(c, meeting.id, 0, first[:half])
    put(c, meeting.id, 1, first[half:])  # sesi pertama terputus di sini
    nxt = state(c, meeting.id).json()["next_chunk"]
    put(c, meeting.id, nxt, second)  # sesi MediaRecorder baru memulai dengan header WebM sendiri
    assert c.post(f"/api/meetings/{meeting.id}/finish", headers=csrf_headers(c)).status_code == 202

    db.expire_all()
    m = db.get(Meeting, meeting.id)
    assert db.scalar(select(Job).where(Job.meeting_id == m.id)).state == "queued"
    assert m.duration_s == pytest.approx(3.0, abs=0.3)  # ffprobe hanya melihat sesi pertama pada berkas yang disambung

    workdir = data_dir / "work" / str(m.id)
    workdir.mkdir(parents=True)
    ConvertStage().run(StageContext(db=db, meeting=m, workdir=workdir, settings=get_settings()))
    with wave.open(str(workdir / "audio.wav")) as w:
        wav_seconds = w.getnframes() / w.getframerate()
    assert wav_seconds == pytest.approx(5.0, abs=0.3)  # kedua sesi terdekode
    assert m.duration_s == pytest.approx(wav_seconds, abs=0.01)  # durasi rapat dikoreksi dari WAV

    # Temuan peramban (Chromium): WebM dua sesi hanya diputar sampai sesi pertama (durasi 3 s, geser ke detik 4 terpotong). Setelah convert
    # audio rapat harus satu berkas WebM utuh yang bisa diputar dan digeser sampai ujung.
    played = data_dir / m.audio_path
    assert played.suffix == ".webm" and m.audio_mime == "audio/webm"
    probed = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(played)], capture_output=True, text=True, check=True).stdout
    assert float(probed) == pytest.approx(5.0, abs=0.3)
    assert not (data_dir / "audio" / str(m.id) / "original.rec").exists()


def test_a_single_session_recording_keeps_its_original_file(client, db, member, meeting, data_dir, tmp_path):
    one = webm(tmp_path, 3)
    c = as_user(client, member)
    put(c, meeting.id, 0, one[: len(one) // 2])
    put(c, meeting.id, 1, one[len(one) // 2 :])
    assert c.post(f"/api/meetings/{meeting.id}/finish", headers=csrf_headers(c)).status_code == 202
    db.expire_all()
    m = db.get(Meeting, meeting.id)
    before = m.audio_path
    workdir = data_dir / "work" / str(m.id)
    workdir.mkdir(parents=True)
    ConvertStage().run(StageContext(db=db, meeting=m, workdir=workdir, settings=get_settings()))
    assert m.audio_path == before and (data_dir / before).is_file()  # tak ada pengodean ulang tanpa perlu
