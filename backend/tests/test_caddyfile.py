"""Penjaga konfigurasi proxy: header keamanan dan batas ukuran badan tak boleh hilang diam-diam (tak ada CI).
Perilakunya sendiri diuji dengan Caddy sungguhan di S22.2 (curl, 413, peramban); di sini hanya memastikan aturannya tetap ada."""
import re
from pathlib import Path

import pytest

CADDYFILE = Path(__file__).resolve().parents[2] / "docker" / "Caddyfile"


@pytest.fixture(scope="module")
def caddy() -> str:
    return CADDYFILE.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "header",
    ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy", "Content-Security-Policy"],
)
def test_proxy_sends_security_header(caddy, header):
    assert re.search(rf"^\s*{header}\s+\"", caddy, re.M), f"{header} hilang dari docker/Caddyfile"


def test_csp_blocks_framing_and_foreign_origins(caddy):
    csp = re.search(r'Content-Security-Policy\s+"([^"]+)"', caddy).group(1)
    assert "frame-ancestors 'none'" in csp
    assert "default-src 'self'" in csp
    assert "object-src 'none'" in csp
    assert "connect-src 'self'" in csp


def test_microphone_is_limited_to_own_origin(caddy):
    assert "microphone=(self)" in caddy


def test_request_bodies_are_capped_per_route(caddy):
    sizes = re.findall(r"request_body\s+@(\w+)\s*\{\s*max_size\s+(\d+|\{\$MAX_UPLOAD_MB:\d+\})(MiB|MB|GiB|GB|KiB|KB)", caddy)
    assert {name for name, _, _ in sizes} == {"audio", "chunk", "voice", "small"}, "setiap kelompok rute butuh batas sendiri"
    small = next(int(n) for name, n, _ in sizes if name == "small")
    assert small <= 1, "rute JSON (termasuk login publik) tak boleh menerima badan besar"
