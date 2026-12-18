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
