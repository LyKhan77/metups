import json

import httpx
import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login
from sqlalchemy import select

from metups.api.deps import current_user  # noqa: F401  (memastikan modul dikenali)
from metups.config import get_settings
from metups.db.models import AppSetting
from metups.errors import Conflict, InvalidInput
from metups.providers.base import ChatDelta, ChatResult, LLMError, LLMUnavailable
from metups.providers.openai_compat import OpenAICompatClient
from metups.services.settings import decrypt_key, get_llm_client, get_llm_settings, is_local_url, save_llm_settings

@pytest.fixture(autouse=True)
def fresh_settings():
    """Tes yang mengubah env tak boleh meninggalkan Settings lama di cache untuk tes berikutnya."""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


LOCAL = "http://192.168.1.20:8080/v1"
EXTERNAL = "https://api.example.com/v1"


# --- is_local_url -------------------------------------------------------------------------

@pytest.mark.parametrize(
    "url",
    [LOCAL, "http://localhost:8080", "http://127.0.0.1:11434/v1", "http://10.1.2.3/v1", "http://172.16.0.5/v1", "http://172.31.255.1/v1",
     "http://192.168.0.1", "http://llm.local/v1", "http://[::1]:8080/v1", "http://llm:8000/v1", "http://host.docker.internal:8080/v1"],
)
def test_private_and_loopback_addresses_are_local(url):
    assert is_local_url(url) is True


@pytest.mark.parametrize(
    "url",
    [EXTERNAL, "https://llm.example.com/v1", "http://8.8.8.8/v1", "http://172.32.0.1/v1", "http://11.0.0.1", "http://192.169.0.1", "https://api.openai.com/v1"],
)
def test_public_addresses_are_not_local(url):
    assert is_local_url(url) is False


@pytest.mark.parametrize("url", ["", "not a url", "ftp://192.168.0.1/v1", "http://", "//192.168.0.1"])
def test_garbage_is_never_local(url):
    assert is_local_url(url) is False


# --- penyimpanan pengaturan ------------------------------------------------------------------

def test_api_key_encrypted_at_rest(db):
    save_llm_settings(db, "http://10.0.0.1/v1", "sk-secret", "m", True)
    db.commit()
    stored = db.get(AppSetting, "llm").value
    assert "sk-secret" not in json.dumps(stored) and stored["api_key_enc"]
    assert decrypt_key(db) == "sk-secret"


def test_keep_existing_key_when_none_sent(db):
    save_llm_settings(db, LOCAL, "sk-1", "m", True)
    save_llm_settings(db, LOCAL, None, "m2", True)
    assert decrypt_key(db) == "sk-1" and get_llm_settings(db).model == "m2"


def test_a_new_key_replaces_the_old_one_and_an_empty_string_clears_it(db):
    save_llm_settings(db, LOCAL, "sk-1", "m", True)
    save_llm_settings(db, LOCAL, "sk-2", "m", True)
    assert decrypt_key(db) == "sk-2"
    save_llm_settings(db, LOCAL, "", "m", True)
    assert decrypt_key(db) is None and get_llm_settings(db).has_key is False


def test_two_saves_of_the_same_key_do_not_look_the_same_at_rest(db):
    save_llm_settings(db, LOCAL, "sk-same", "m", True)
    first = db.get(AppSetting, "llm").value["api_key_enc"]
    save_llm_settings(db, LOCAL, "sk-same", "m", True)
    assert db.get(AppSetting, "llm").value["api_key_enc"] != first  # Fernet memakai IV acak


def test_a_stored_key_is_unreadable_after_secret_key_changes_and_says_so(db, monkeypatch):
    save_llm_settings(db, LOCAL, "sk-1", "m", True)
    db.commit()
    monkeypatch.setenv("SECRET_KEY", "kunci-lain-" + "z" * 40)
    get_settings.cache_clear()
    with pytest.raises(InvalidInput, match="SECRET_KEY"):
        decrypt_key(db)


def test_external_url_requires_confirmation(db):
    with pytest.raises(Conflict):
        save_llm_settings(db, EXTERNAL, "k", "m", confirm_external=False)
    assert db.get(AppSetting, "llm") is None
    save_llm_settings(db, EXTERNAL, "k", "m", confirm_external=True)
    assert get_llm_settings(db).is_local is False


def test_local_url_needs_no_confirmation(db):
    save_llm_settings(db, LOCAL, None, "m", confirm_external=False)


@pytest.mark.parametrize("url, model", [("bukan-url", "m"), ("ftp://x/v1", "m"), (LOCAL, ""), (LOCAL, "   ")])
def test_invalid_settings_are_rejected(db, url, model):
    with pytest.raises(InvalidInput):
        save_llm_settings(db, url, None, model, True)


def test_env_values_are_the_defaults_until_the_admin_saves(db, monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", LOCAL)
    monkeypatch.setenv("LLM_MODEL", "Qwen-env")
    monkeypatch.setenv("LLM_API_KEY", "sk-env")
    get_settings.cache_clear()
    s = get_llm_settings(db)
    assert (s.base_url, s.model, s.has_key, s.is_local) == (LOCAL, "Qwen-env", True, True) and decrypt_key(db) == "sk-env"
    save_llm_settings(db, "http://10.0.0.9/v1", "sk-db", "Qwen-db", True)
    assert get_llm_settings(db).model == "Qwen-db" and decrypt_key(db) == "sk-db"


def test_get_llm_client_uses_the_saved_values(db):
    save_llm_settings(db, LOCAL, "sk-1", "Qwen", True)
    c = get_llm_client(db)
    assert (c.base_url, c.model) == (LOCAL, "Qwen")


def test_get_llm_client_without_configuration_says_what_to_do(db):
    with pytest.raises(InvalidInput, match="Pengaturan"):
        get_llm_client(db)


# --- klien OpenAI-compatible --------------------------------------------------------------------

def client_for(handler, **kw) -> OpenAICompatClient:
    return OpenAICompatClient("http://x/v1/", "sk-test", "Qwen", transport=httpx.MockTransport(handler), **kw)


def ok(message: dict, finish="stop") -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": message, "finish_reason": finish}]})


def test_chat_returns_text_and_sends_auth_model_and_low_temperature():
    seen = {}

    def handler(req: httpx.Request):
        seen.update(url=str(req.url), auth=req.headers["authorization"], body=json.loads(req.content))
        return ok({"role": "assistant", "content": "Halo"})

    r = client_for(handler).chat([{"role": "user", "content": "hai"}])
    assert isinstance(r, ChatResult) and r.content == "Halo" and r.tool_calls == [] and r.finish_reason == "stop"
    assert seen["url"] == "http://x/v1/chat/completions" and seen["auth"] == "Bearer sk-test"
    assert seen["body"]["model"] == "Qwen" and seen["body"]["temperature"] == 0.2 and "tools" not in seen["body"]


def test_no_authorization_header_without_a_key():
    seen = {}
    c = OpenAICompatClient("http://x/v1", "", "m", transport=httpx.MockTransport(lambda r: (seen.update(h=dict(r.headers)), ok({"content": "a"}))[1]))
    c.chat([{"role": "user", "content": "a"}])
    assert "authorization" not in seen["h"]


def test_json_mode_and_tools_are_forwarded():
    seen = {}
    tools = [{"type": "function", "function": {"name": "f", "parameters": {"type": "object", "properties": {}}}}]

    def handler(req):
        seen.update(json.loads(req.content))
        return ok({"content": "{}"})

    client_for(handler).chat([{"role": "user", "content": "a"}], tools=tools, json_mode=True)
    assert seen["response_format"] == {"type": "json_object"} and seen["tools"] == tools


def test_tool_calls_are_parsed_with_arguments_as_a_dict_and_the_raw_message_is_kept_for_the_next_turn():
    msg = {
        "role": "assistant", "content": None,
        "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "list_meetings", "arguments": '{"date": "14-12-2026"}'}}],
    }
    r = client_for(lambda req: ok(msg, "tool_calls")).chat([{"role": "user", "content": "a"}])
    assert [(t.id, t.name, t.arguments) for t in r.tool_calls] == [("c1", "list_meetings", {"date": "14-12-2026"})]
    assert r.content == "" and r.finish_reason == "tool_calls" and r.message["tool_calls"][0]["id"] == "c1"


def test_broken_tool_arguments_become_an_llm_error_not_a_crash():
    msg = {"content": None, "tool_calls": [{"id": "c1", "function": {"name": "f", "arguments": "{bukan json"}}]}
    with pytest.raises(LLMError):
        client_for(lambda req: ok(msg, "tool_calls")).chat([{"role": "user", "content": "a"}])


def test_think_blocks_are_removed_and_reasoning_is_kept_separately():
    r = client_for(lambda req: ok({"content": "<think>mikir dulu</think>{\"a\": 1}", "reasoning_content": "alasan"})).chat([{"role": "user", "content": "a"}])
    assert r.content == '{"a": 1}' and r.reasoning == "alasan"


def test_timeout_raises_llm_unavailable():
    def handler(req):
        raise httpx.ReadTimeout("t")

    with pytest.raises(LLMUnavailable):
        client_for(handler).chat([{"role": "user", "content": "a"}])


def test_connection_refused_raises_llm_unavailable_with_the_host_but_never_the_key():
    def handler(req):
        raise httpx.ConnectError("refused")

    with pytest.raises(LLMUnavailable) as e:
        client_for(handler).chat([{"role": "user", "content": "a"}])
    assert "x" in str(e.value) and "sk-test" not in str(e.value)


@pytest.mark.parametrize("status", [429, 500, 502, 503])
def test_retryable_http_statuses_raise_llm_unavailable(status):
    with pytest.raises(LLMUnavailable):
        client_for(lambda req: httpx.Response(status, text="gagal")).chat([{"role": "user", "content": "a"}])


@pytest.mark.parametrize("status", [400, 401, 404])
def test_client_errors_raise_llm_error_and_do_not_leak_the_key(status):
    with pytest.raises(LLMError) as e:
        client_for(lambda req: httpx.Response(status, text="Authorization: Bearer sk-test salah")).chat([{"role": "user", "content": "a"}])
    assert "sk-test" not in str(e.value) and not isinstance(e.value, LLMUnavailable)


def test_malformed_response_is_an_llm_error():
    with pytest.raises(LLMError):
        client_for(lambda req: httpx.Response(200, json={"oops": True})).chat([{"role": "user", "content": "a"}])
    with pytest.raises(LLMError):
        client_for(lambda req: httpx.Response(200, text="<html>")).chat([{"role": "user", "content": "a"}])


def sse(*events: dict | str) -> httpx.Response:
    body = "".join(f"data: {e if isinstance(e, str) else json.dumps(e)}\n\n" for e in events)
    return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body.encode())


def test_streaming_yields_deltas_until_done():
    chunks = [
        {"choices": [{"delta": {"content": "Ha"}}]},
        {"choices": [{"delta": {"content": "lo"}}]},
        {"choices": [{"delta": {}, "finish_reason": "stop"}]},
        "[DONE]",
    ]
    out = list(client_for(lambda req: sse(*chunks)).chat([{"role": "user", "content": "a"}], stream=True))
    assert all(isinstance(d, ChatDelta) for d in out)
    assert "".join(d.content for d in out) == "Halo" and out[-1].finish_reason == "stop"


def test_streaming_ignores_the_closing_usage_chunk_that_has_no_choices():
    # Server OpenAI-compatible yang dicoba 2026-12-17 menutup aliran dengan {"choices": [], "usage": {...}} sebelum [DONE];
    # tanpa ini setiap jawaban Comi gagal dengan "Aliran jawaban LLM tidak sesuai format".
    chunks = [
        {"choices": [{"delta": {"role": "assistant", "content": None}}]},
        {"choices": [{"delta": {"content": "Halo"}}]},
        {"choices": [{"delta": {}, "finish_reason": "stop"}]},
        {"choices": [], "usage": {"completion_tokens": 3, "total_tokens": 9}},
        "[DONE]",
    ]
    out = list(client_for(lambda req: sse(*chunks)).chat([{"role": "user", "content": "a"}], stream=True))
    assert "".join(d.content for d in out) == "Halo" and out[-1].finish_reason == "stop"


def test_a_stream_chunk_without_any_choices_key_is_still_a_format_error():
    with pytest.raises(LLMError):
        list(client_for(lambda req: sse({"oops": True})).chat([{"role": "user", "content": "a"}], stream=True))


def test_streaming_sets_the_stream_flag_and_skips_keepalive_lines():
    seen = {}

    def handler(req):
        seen.update(json.loads(req.content))
        return httpx.Response(200, content=b": keep-alive\n\ndata: " + json.dumps({"choices": [{"delta": {"content": "x"}}]}).encode() + b"\n\ndata: [DONE]\n\n")

    assert "".join(d.content for d in client_for(handler).chat([{"role": "user", "content": "a"}], stream=True)) == "x"
    assert seen["stream"] is True


def test_streaming_timeout_midway_is_llm_unavailable():
    class Boom(httpx.SyncByteStream):
        def __iter__(self):
            yield b'data: {"choices": [{"delta": {"content": "a"}}]}\n\n'
            raise httpx.ReadTimeout("putus")

    c = client_for(lambda req: httpx.Response(200, stream=Boom()))
    with pytest.raises(LLMUnavailable):
        list(c.chat([{"role": "user", "content": "a"}], stream=True))


def test_streaming_drops_think_text():
    chunks = [{"choices": [{"delta": {"reasoning_content": "mikir"}}]}, {"choices": [{"delta": {"content": "jawab"}}]}, "[DONE]"]
    out = list(client_for(lambda req: sse(*chunks)).chat([{"role": "user", "content": "a"}], stream=True))
    assert "".join(d.content for d in out) == "jawab" and "".join(d.reasoning for d in out) == "mikir"


# --- API -------------------------------------------------------------------------------------------

def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def put_settings(c, **llm):
    body = {"base_url": LOCAL, "model": "Qwen", "api_key": None, "confirm_external": False, **llm}
    return c.put("/api/admin/settings", json={"llm": body}, headers=csrf_headers(c))


def test_member_cannot_read_or_write_settings(client, member):
    c = as_user(client, member)
    assert c.get("/api/admin/settings").status_code == 403
    assert put_settings(c).status_code == 403
    assert c.post("/api/admin/llm/test", headers=csrf_headers(c)).status_code == 403


def test_settings_response_marks_is_local_and_has_key_but_never_the_key(client, admin):
    c = as_user(client, admin)
    assert put_settings(c, api_key="sk-secret").status_code == 200
    r = c.get("/api/admin/settings")
    assert r.json()["llm"] == {"base_url": LOCAL, "model": "Qwen", "has_key": True, "is_local": True}
    assert "sk-secret" not in r.text and "sk-secret" not in put_settings(c, api_key="sk-secret").text


def test_external_url_requires_confirmation_over_the_api(client, admin):
    c = as_user(client, admin)
    assert put_settings(c, base_url=EXTERNAL, confirm_external=False).status_code == 409
    assert put_settings(c, base_url=EXTERNAL, confirm_external=True).status_code == 200
    assert c.get("/api/admin/settings").json()["llm"]["is_local"] is False


@pytest.mark.parametrize("patch", [{"base_url": "bukan-url"}, {"model": ""}])
def test_invalid_settings_are_422(client, admin, patch):
    assert put_settings(as_user(client, admin), **patch).status_code == 422


def test_saving_needs_csrf(client, admin):
    c = as_user(client, admin)
    assert c.put("/api/admin/settings", json={"llm": {"base_url": LOCAL, "model": "m"}}).status_code == 403


def test_privacy_flag_visible_to_members_without_host(client, member, admin):
    assert as_user(client, member).get("/api/privacy").json() == {"llm_is_local": True}  # belum dikonfigurasi: tak ada yang keluar
    put_settings(as_user(client, admin), base_url=EXTERNAL, confirm_external=True)
    r = as_user(client, member).get("/api/privacy")
    assert r.json() == {"llm_is_local": False} and "example.com" not in r.text
    put_settings(as_user(client, admin))
    assert as_user(client, member).get("/api/privacy").json() == {"llm_is_local": True}


def test_privacy_endpoint_requires_login(client):
    assert client.get("/api/privacy").status_code == 401


def test_connection_test_reports_success_and_failure_in_plain_words(client, admin, db):
    from metups.api.routers.admin import llm_client

    class Good:
        def chat(self, messages, **kw):
            return ChatResult(content="ok", tool_calls=[], finish_reason="stop", reasoning="", message={})

    class Down:
        def chat(self, messages, **kw):
            raise LLMUnavailable("Server LLM tidak terjangkau (192.168.1.20).")

    c = as_user(client, admin)
    client.app.dependency_overrides[llm_client] = lambda: Good()
    assert c.post("/api/admin/llm/test", headers=csrf_headers(c)).json() == {"ok": True, "detail": "Terhubung. Model menjawab: ok"}
    client.app.dependency_overrides[llm_client] = lambda: Down()
    r = c.post("/api/admin/llm/test", headers=csrf_headers(c)).json()
    assert r["ok"] is False and "tidak terjangkau" in r["detail"]


def test_connection_test_without_configuration_says_where_to_configure(client, admin):
    c = as_user(client, admin)
    r = c.post("/api/admin/llm/test", headers=csrf_headers(c)).json()
    assert r["ok"] is False and "Pengaturan" in r["detail"]
