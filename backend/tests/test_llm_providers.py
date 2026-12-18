"""Penyedia AI siap pakai (S16): daftar model dari `/models`, kunci tersimpan tak ikut ke server lain, dan header sesi OpenCode."""
import httpx
import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login

from metups.config import get_settings
from metups.errors import LLMError, LLMUnavailable
from metups.providers.openai_compat import OpenAICompatClient, list_models
from metups.services.settings import decrypt_key, save_llm_settings

EXTERNAL = "https://api.example.com/v1"
OTHER = "https://other.example.org/v1"


@pytest.fixture(autouse=True)
def fresh_settings():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def transport(handler):
    return httpx.MockTransport(handler)


# --- kunci tersimpan hanya berlaku untuk server yang sama -------------------------------------------

def test_a_stored_key_does_not_follow_a_new_address_on_another_host(db):
    save_llm_settings(db, EXTERNAL, "kunci-rahasia", "m", True)
    save_llm_settings(db, OTHER, None, "m", True)  # kunci tak dikirim: jangan bawa kunci penyedia lama ke penyedia baru
    assert decrypt_key(db) is None


def test_a_stored_key_is_kept_when_only_the_path_or_model_changes(db):
    save_llm_settings(db, EXTERNAL, "kunci-rahasia", "m", True)
    save_llm_settings(db, "https://api.example.com/v2", None, "model-lain", True)
    assert decrypt_key(db) == "kunci-rahasia"


def test_an_explicit_new_key_is_kept_even_on_another_host(db):
    save_llm_settings(db, EXTERNAL, "kunci-lama", "m", True)
    save_llm_settings(db, OTHER, "kunci-baru", "m", True)
    assert decrypt_key(db) == "kunci-baru"


# --- OpenCode: sesi wajib untuk model Go --------------------------------------------------------------

def capture_headers(base_url: str, calls: int = 2) -> list[httpx.Headers]:
    seen: list[httpx.Headers] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers)
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]})

    client = OpenAICompatClient(base_url, "k", "m", transport=transport(handler))
    for _ in range(calls):
        client.chat([{"role": "user", "content": "hai"}])
    return seen


def test_opencode_hosts_get_a_stable_session_id_and_our_own_user_agent():
    for base in ("https://opencode.ai/zen/go/v1", "https://opencode.ai/inference/v1"):
        first, second = capture_headers(base)
        assert first["x-opencode-session"] and first["x-opencode-session"] == second["x-opencode-session"]
        assert first["user-agent"].startswith("Metups/")


def test_other_hosts_get_neither_header():
    (headers, _) = capture_headers("https://openrouter.ai/api/v1")
    assert "x-opencode-session" not in headers and not headers["user-agent"].startswith("Metups/")


# --- daftar model --------------------------------------------------------------------------------------

def test_list_models_reads_ids_sorted_and_strips_the_gemini_models_prefix():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET" and str(request.url) == "https://api.example.com/v1/models" and request.headers["authorization"] == "Bearer k"
        return httpx.Response(200, json={"data": [{"id": "zeta"}, {"id": "models/gemini-2.5-flash"}, {"id": "alpha"}, {"object": "x"}, {"id": "alpha"}]})

    assert list_models("https://api.example.com/v1/", "k", transport=transport(handler)) == ["alpha", "gemini-2.5-flash", "zeta"]


def test_list_models_sends_no_authorization_without_a_key():
    def handler(request: httpx.Request) -> httpx.Response:
        assert "authorization" not in request.headers
        return httpx.Response(200, json={"data": [{"id": "llama3"}]})

    assert list_models("http://localhost:11434/v1", None, transport=transport(handler)) == ["llama3"]


def test_list_models_is_capped():
    big = {"data": [{"id": f"m{i:05d}"} for i in range(5000)]}
    assert len(list_models(EXTERNAL, "k", transport=transport(lambda r: httpx.Response(200, json=big)))) == 1000


def test_list_models_errors_are_plain_and_never_leak_the_key():
    with pytest.raises(LLMError) as e:
        list_models(EXTERNAL, "kunci-rahasia", transport=transport(lambda r: httpx.Response(401, text="bad key kunci-rahasia")))
    assert "401" in str(e.value) and "kunci-rahasia" not in str(e.value)
    with pytest.raises(LLMError, match="Daftar model"):
        list_models(EXTERNAL, "k", transport=transport(lambda r: httpx.Response(200, text="<html>bukan json</html>")))
    with pytest.raises(LLMError, match="Daftar model"):
        list_models(EXTERNAL, "k", transport=transport(lambda r: httpx.Response(200, json={"data": []})))  # kosong: tak ada yang bisa dipilih
    with pytest.raises(LLMUnavailable, match="api.example.com"):
        list_models(EXTERNAL, "k", transport=transport(lambda r: (_ for _ in ()).throw(httpx.ConnectError("x"))))


# --- API ------------------------------------------------------------------------------------------------

@pytest.fixture
def fake_list(monkeypatch):
    calls: list[tuple] = []

    def fake(base_url, api_key, **kwargs):
        calls.append((base_url, api_key))
        return ["a", "b"]

    monkeypatch.setattr("metups.api.routers.admin.list_models", fake)
    return calls


def post_models(c, body, headers=None):
    return c.post("/api/admin/llm/models", json=body, headers={**csrf_headers(c), **(headers or {})})


def test_members_cannot_list_models_and_csrf_is_required(client, member, admin, fake_list):
    assert post_models(as_user(client, member), {"base_url": EXTERNAL}).status_code == 403
    c = as_user(client, admin)
    assert c.post("/api/admin/llm/models", json={"base_url": EXTERNAL}).status_code == 403
    assert fake_list == []


def test_the_endpoint_returns_model_ids_for_an_unsaved_address_and_key(client, admin, fake_list):
    r = post_models(as_user(client, admin), {"base_url": EXTERNAL, "api_key": "baru"})
    assert r.status_code == 200 and r.json() == {"models": ["a", "b"]}
    assert fake_list == [(EXTERNAL, "baru")]


def test_without_a_key_the_saved_key_is_used_only_for_the_same_host(client, admin, db, fake_list):
    save_llm_settings(db, EXTERNAL, "tersimpan", "m", True)
    db.commit()
    c = as_user(client, admin)
    post_models(c, {"base_url": "https://api.example.com/v1/"})
    post_models(c, {"base_url": OTHER})
    assert fake_list == [("https://api.example.com/v1/", "tersimpan"), (OTHER, None)]


@pytest.mark.parametrize("url", ["ftp://x/v1", "bukan url", "", "http://"])
def test_the_endpoint_rejects_non_http_addresses(client, admin, fake_list, url):
    assert post_models(as_user(client, admin), {"base_url": url}).status_code == 422
    assert fake_list == []


def test_provider_errors_come_back_in_the_request_language(client, admin, monkeypatch):
    def boom(base_url, api_key, **kwargs):
        raise LLMUnavailable("Server LLM tidak terjangkau ({host}). Periksa alamat dan apakah servernya menyala.", host="api.example.com")

    monkeypatch.setattr("metups.api.routers.admin.list_models", boom)
    r = post_models(as_user(client, admin), {"base_url": EXTERNAL}, {"Accept-Language": "en"})
    assert r.status_code == 503 and r.json()["detail"] == "The LLM server could not be reached (api.example.com). Check the address and whether the server is running."


def test_the_connection_test_speaks_the_request_language_too(client, admin):
    c = as_user(client, admin)
    r = c.post("/api/admin/llm/test", headers={**csrf_headers(c), "Accept-Language": "en"})
    # LLM belum dikonfigurasi: galat ditangkap dan dikembalikan sebagai kalimat, bukan status galat
    body = r.json()
    assert body["ok"] is False and body["detail"] == "The LLM is not configured. Set the address, model and key in Settings."


# --- mode demo menimpa model yang diatur ---------------------------------------------------------------

@pytest.mark.parametrize("mode", ["demo", "real"])
def test_the_settings_say_which_provider_mode_is_running(client, admin, monkeypatch, mode):
    monkeypatch.setenv("PROVIDERS_MODE", mode)
    get_settings.cache_clear()
    assert as_user(client, admin).get("/api/admin/settings").json()["providers_mode"] == mode
