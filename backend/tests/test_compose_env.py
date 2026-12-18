"""Berkas compose: pengaturan yang hanya berlaku untuk worker tak boleh bocor ke api, yang tak punya GPU."""
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")
COMPOSE = Path(__file__).resolve().parents[2] / "docker-compose.yml"


def services() -> dict:
    return yaml.safe_load(COMPOSE.read_text(encoding="utf-8"))["services"]


def test_the_api_picks_its_own_device_even_when_env_says_cuda():
    # .env berisi ASR_DEVICE=cuda (ditulis skrip pemasangan untuk worker); api tak punya GPU, dan pengenal suara (pyannote) jalan di proses api.
    # Tanpa ini pendaftaran suara gagal: "Found no NVIDIA driver on your system".
    assert services()["api"]["environment"]["ASR_DEVICE"] == "auto"


def test_the_worker_still_follows_the_env_file():
    assert services()["worker"]["environment"]["ASR_DEVICE"].startswith("${ASR_DEVICE")


# --- S22.5: variabel `.env.example` yang dibaca aplikasi harus sampai ke kontainer ---------------------------------------------
# Compose hanya meneruskan yang tercantum di `x-backend-env`; yang tak tercantum diam-diam tak berpengaruh di Docker (nilai bawaan kode berlaku).
import re  # noqa: E402

from metups.config import Settings  # noqa: E402

ROOT = COMPOSE.parent
# Tetap di Compose, tidak dari .env: alamat dan lokasi di dalam jaringan Compose (.env.example menyebut nilai untuk menjalankan tanpa Docker).
FIXED_IN_COMPOSE = {"DATABASE_URL", "DATA_DIR"}


def _example_keys() -> set[str]:
    text = (ROOT / ".env.example").read_text(encoding="utf-8")
    return set(re.findall(r"^#?\s*([A-Z][A-Z0-9_]+)=", text, re.M))


def test_settings_in_env_example_reach_the_containers():
    passed = set(yaml.safe_load(COMPOSE.read_text(encoding="utf-8"))["x-backend-env"])
    read_by_app = {name.upper() for name in Settings.model_fields}
    missing = (_example_keys() & read_by_app) - passed - FIXED_IN_COMPOSE
    assert not missing, f"tercantum di .env.example dan dibaca aplikasi, tetapi tak diteruskan Compose: {sorted(missing)}"


def test_proxy_upload_cap_follows_the_app_limit():
    assert "MAX_UPLOAD_MB" in services()["proxy"]["environment"]
    caddy = (ROOT / "docker" / "Caddyfile").read_text(encoding="utf-8")
    assert re.search(r"@audio.*?max_size \{\$MAX_UPLOAD_MB:500\}MiB", caddy, re.S)
