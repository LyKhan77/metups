import pytest
from pydantic import ValidationError

from metups.config import Settings


def test_settings_defaults(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    s = Settings(_env_file=None)
    assert s.tz == "Asia/Jakarta" and s.asr_model == "large-v3-turbo" and s.asr_compute_type == "int8" and s.max_meeting_hours == 3
    assert s.max_upload_mb == 500 and s.comi_mode == "tools" and s.embed_model == "BAAI/bge-m3"


def test_settings_requires_secret_key(monkeypatch):
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_rejects_short_secret_key(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "pendek")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_settings_session_and_cookie_defaults(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    s = Settings(_env_file=None)
    assert s.session_days == 7 and s.cookie_secure is False
