import shutil
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from helpers import login

from metups.config import get_settings
from metups.services.meetings import create_meeting

FIXTURES = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)
SIZE = (FIXTURES / "tiny.wav").stat().st_size


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def meeting_with_audio(db, member, data_dir):
    m = create_meeting(db, member, "Rapat audio", NOW, [])
    target = data_dir / "audio" / str(m.id) / "original.bin"
    target.parent.mkdir(parents=True)
    shutil.copy(FIXTURES / "tiny.wav", target)
    m.audio_path, m.audio_mime, m.status = target.relative_to(data_dir).as_posix(), "audio/wav", "done"
    db.commit()
    return m


def get_as(client, user, path, headers=None):
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c.get(path, headers=headers or {})


def audio_url(m):
    return f"/api/meetings/{m.id}/audio"


def test_range_request_returns_206_and_slice(client, member, meeting_with_audio):
    r = get_as(client, member, audio_url(meeting_with_audio), {"Range": "bytes=0-9"})
    assert r.status_code == 206 and len(r.content) == 10
    assert r.content == (FIXTURES / "tiny.wav").read_bytes()[:10]
    assert r.headers["content-range"] == f"bytes 0-9/{SIZE}"


def test_full_request_is_200_with_type_length_and_range_support(client, member, meeting_with_audio):
    r = get_as(client, member, audio_url(meeting_with_audio))
    assert r.status_code == 200 and len(r.content) == SIZE
    assert r.headers["content-type"].startswith("audio/wav") and r.headers["accept-ranges"] == "bytes"


def test_open_ended_and_suffix_ranges(client, member, meeting_with_audio):
    raw = (FIXTURES / "tiny.wav").read_bytes()
    tail = get_as(client, member, audio_url(meeting_with_audio), {"Range": "bytes=-16"})
    assert tail.status_code == 206 and tail.content == raw[-16:]
    rest = get_as(client, member, audio_url(meeting_with_audio), {"Range": f"bytes={SIZE - 5}-"})
    assert rest.status_code == 206 and rest.content == raw[-5:]


def test_unsatisfiable_range_is_416(client, member, meeting_with_audio):
    r = get_as(client, member, audio_url(meeting_with_audio), {"Range": f"bytes={SIZE + 100}-{SIZE + 200}"})
    assert r.status_code == 416


def test_audio_forbidden_for_non_participant(client, other_member, meeting_with_audio):
    r = get_as(client, other_member, audio_url(meeting_with_audio))
    assert r.status_code == 404 and r.content[:4] != b"RIFF"


def test_admin_may_listen_to_any_meeting(client, admin, meeting_with_audio):
    assert get_as(client, admin, audio_url(meeting_with_audio)).status_code == 200


def test_audio_requires_login(client, meeting_with_audio):
    assert client.get(audio_url(meeting_with_audio)).status_code == 401


def test_audio_gone_returns_410_with_an_explanation(client, db, member, meeting_with_audio):
    meeting_with_audio.audio_deleted_at = NOW
    db.commit()
    r = get_as(client, member, audio_url(meeting_with_audio))
    assert r.status_code == 410 and "dihapus" in r.json()["detail"]


def test_meeting_without_audio_is_404(client, db, member):
    m = create_meeting(db, member, "Kosong", NOW, [])
    r = get_as(client, member, audio_url(m))
    assert r.status_code == 404 and "belum" in r.json()["detail"].lower()


def test_missing_file_on_disk_is_a_clear_404_not_a_crash(client, member, meeting_with_audio, data_dir):
    (data_dir / meeting_with_audio.audio_path).unlink()
    assert get_as(client, member, audio_url(meeting_with_audio)).status_code == 404


def test_a_path_escaping_the_data_dir_is_never_served(client, db, member, meeting_with_audio, data_dir):
    secret = data_dir.parent / "rahasia.txt"
    secret.write_text("jangan bocor")
    meeting_with_audio.audio_path = "../rahasia.txt"
    db.commit()
    r = get_as(client, member, audio_url(meeting_with_audio))
    assert r.status_code == 404 and "jangan bocor" not in r.text
