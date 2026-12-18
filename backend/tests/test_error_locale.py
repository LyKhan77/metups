"""Pesan galat menurut bahasa permintaan (`Accept-Language`): Indonesia bawaan, English bila diminta.
Sumber pesan adalah teks Indonesia (msgid); `metups.i18n.EN` memuat terjemahannya, dan tes AST di bawah menjaga agar tak ada
pesan baru yang lupa diterjemahkan."""
import ast
from pathlib import Path

import pytest
from helpers import csrf_headers, login

from metups import errors
from metups.i18n import EN, NON_ERROR_MESSAGES, parse_accept_language, translate_message

SRC = Path(__file__).parent.parent / "src" / "metups"
EN_HEADERS = {"Accept-Language": "en-US,en;q=0.9,id;q=0.8"}
# pesan untuk model (hasil alat Comi) dan galat Python mentah, bukan teks untuk pengguna
EXEMPT_FILES = {"services/assistant/tools.py"}
ERROR_NAMES = {"NotFound", "InvalidAudio", "Forbidden", "Conflict", "Unauthenticated", "TooManyRequests", "InvalidInput", "TooLarge", "Gone", "ServiceUnavailable", "LLMError", "LLMUnavailable", "LLMNotConfigured", "MetupsError"}


@pytest.mark.parametrize(
    "header, expected",
    [
        (None, "id"), ("", "id"), ("id-ID,id;q=0.9", "id"), ("en", "en"), ("en-US,en;q=0.9", "en"), ("EN-gb", "en"),
        ("fr-FR,fr;q=0.9", "id"), ("*", "id"), ("en;q=0", "id"), ("id;q=0.5, en;q=0.9", "en"), ("garbage;;;", "id"),
    ],
)
def test_the_request_language_is_indonesian_unless_english_is_preferred(header, expected):
    assert parse_accept_language(header) == expected


def test_an_error_keeps_its_indonesian_text_for_str_and_for_formatting():
    e = errors.InvalidInput("Judul rapat wajib diisi dan maksimal {max} karakter.", max=200)
    assert str(e) == "Judul rapat wajib diisi dan maksimal 200 karakter."
    assert errors.NotFound("Rapat tidak ditemukan.").params == {}


def test_translate_message_formats_parameters_in_both_languages():
    msg = "Judul rapat wajib diisi dan maksimal {max} karakter."
    assert translate_message(msg, {"max": 200}, "id") == "Judul rapat wajib diisi dan maksimal 200 karakter."
    assert translate_message(msg, {"max": 200}, "en") == "The meeting title is required and can be at most 200 characters."
    assert translate_message("pesan yang tak ada di katalog", {}, "en") == "pesan yang tak ada di katalog"  # jatuh ke teks sumber, tak pernah kosong


def test_default_requests_still_get_indonesian(client):
    r = client.get("/api/me")
    assert (r.status_code, r.json()["detail"]) == (401, "Silakan masuk terlebih dahulu.")


def test_english_requests_get_english_for_unauthenticated_errors(client):
    r = client.get("/api/me", headers=EN_HEADERS)
    assert (r.status_code, r.json()["detail"]) == (401, "Please sign in first.")
    bad = client.post("/api/auth/login", json={"email": "x@y.z", "password": "salah"}, headers=EN_HEADERS)
    assert (bad.status_code, bad.json()["detail"]) == (401, "Incorrect email or password.")


def test_english_requests_get_english_for_authenticated_errors(client, member):
    login(client, member)
    assert client.get("/api/admin/users", headers=EN_HEADERS).json()["detail"] == "Only admins may do this."
    assert client.get("/api/meetings/99999", headers=EN_HEADERS).json()["detail"] == "Meeting not found."
    assert client.get("/api/meetings/99999").json()["detail"] == "Rapat tidak ditemukan."


def test_a_message_with_parameters_is_translated_with_its_values(client, member):
    login(client, member)
    r = client.post("/api/meetings", json={"title": "x" * 300, "started_at": "2026-12-15T02:00:00Z", "participant_ids": []}, headers={**csrf_headers(client), **EN_HEADERS})
    assert r.status_code == 422
    assert r.json()["detail"] == "The meeting title is required and can be at most 200 characters."


def _literal_messages() -> tuple[set[str], list[str]]:
    """Semua pesan literal pada raise sub-kelas MetupsError, dan lokasi pesan f-string (harus memakai parameter)."""
    messages: set[str] = set()
    fstrings: list[str] = []
    for f in sorted(SRC.rglob("*.py")):
        rel = f.relative_to(SRC).as_posix()
        if rel in EXEMPT_FILES:
            continue
        tree = ast.parse(f.read_text(encoding="utf-8"))
        consts = {
            t.targets[0].id: t.value.value
            for t in ast.walk(tree)
            if isinstance(t, ast.Assign) and len(t.targets) == 1 and isinstance(t.targets[0], ast.Name) and isinstance(t.value, ast.Constant) and isinstance(t.value.value, str)
        }
        for n in ast.walk(tree):
            if not (isinstance(n, ast.Call) and n.args):
                continue
            name = n.func.id if isinstance(n.func, ast.Name) else n.func.attr if isinstance(n.func, ast.Attribute) else None
            if name not in ERROR_NAMES:
                continue
            arg = n.args[0]
            if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                messages.add(arg.value)
            elif isinstance(arg, ast.Name) and arg.id in consts:
                messages.add(consts[arg.id])
            elif isinstance(arg, ast.JoinedStr):
                fstrings.append(f"{rel}:{arg.lineno}")
    return messages, fstrings


def test_no_user_facing_error_is_an_f_string():
    _, fstrings = _literal_messages()
    assert fstrings == [], "pakai pesan bertanda {param} dan kirim nilainya sebagai argumen kata kunci agar bisa diterjemahkan"


def test_every_error_message_has_an_english_translation():
    messages, _ = _literal_messages()
    messages -= {m for m in messages if m in {"", "{}"}}
    assert sorted(m for m in messages if m not in EN) == []


def test_no_translation_is_stale_or_forgot_a_placeholder():
    messages, _ = _literal_messages()
    from metups.services.assistant.agent import ERRORS

    known = messages | set(ERRORS.values()) | NON_ERROR_MESSAGES
    assert sorted(k for k in EN if k not in known) == []  # entri tanpa pemakai
    import re

    bad = [k for k, v in EN.items() if sorted(re.findall(r"\{(\w+)[^}]*\}", k)) != sorted(re.findall(r"\{(\w+)[^}]*\}", v))]
    assert bad == []  # placeholder Indonesia dan English harus sama


def test_comi_error_events_follow_the_users_language():
    from metups.services.assistant.agent import ERRORS, _error

    for code in ERRORS:
        assert _error(code, "en").data["message"] != _error(code, "id").data["message"]
        assert _error(code).data["message"] == ERRORS[code]
