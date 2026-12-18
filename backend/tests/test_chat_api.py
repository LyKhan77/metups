import json
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login, make, recap

from metups.api.routers import chat as chat_router
from metups.config import get_settings
from metups.db.models import ChatMessage, ChatSession
from metups.errors import LLMNotConfigured
from metups.providers.fakes import FakeLLM, tool_reply

MON = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    monkeypatch.setattr("metups.services.search.get_text_embedder", lambda settings: None)
    monkeypatch.setattr("metups.services.assistant.agent.DELTA_DELAY_S", 0)


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


def use_llm(client, llm):
    client.app.dependency_overrides[chat_router.chat_llm] = lambda: llm
    client.app.dependency_overrides[chat_router.app_today] = lambda: date(2026, 12, 15)


def parse_sse(body: str) -> list[tuple[str, dict]]:
    out = []
    for block in body.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


def start(c, title=None):
    r = c.post("/api/chat/sessions", json={}, headers=csrf_headers(c))
    assert r.status_code == 201
    return r.json()


def ask(c, session_id, content, **kw):
    return c.post(f"/api/chat/sessions/{session_id}/messages", json={"content": content}, headers=csrf_headers(c), **kw)


# --- sesi -----------------------------------------------------------------------------------------

def test_create_and_list_own_sessions_newest_first(client, db, member, other_member):
    c = as_user(client, member)
    a, b = start(c), start(c)
    start(as_user(client, other_member))
    assert a["title"] == "Percakapan baru" and {"id", "title", "created_at"} <= set(a)
    assert [s["id"] for s in c.get("/api/chat/sessions").json()] == [b["id"], a["id"]]


def test_history_of_a_session_lists_messages_with_citations(client, db, member):
    c = as_user(client, member)
    s = start(c)
    mine = make(db, member, "Terlihat", MON, texts=["a"])
    cite = [{"segment_id": mine.segs[0].id, "meeting_id": mine.id, "meeting_title": "Terlihat", "text": "a"}]
    db.add_all([ChatMessage(session_id=s["id"], role="user", content="Halo"), ChatMessage(session_id=s["id"], role="assistant", content="Hai [S1]", citations=cite, tool_trace=[{"name": "x"}])])
    db.flush()
    body = c.get(f"/api/chat/sessions/{s['id']}").json()
    assert [(m["role"], m["content"]) for m in body["messages"]] == [("user", "Halo"), ("assistant", "Hai [S1]")]
    assert body["messages"][1]["citations"] == cite and "tool_trace" not in body["messages"][1]


def _answer_citing(db, session_id, *meetings):
    cites = [{"segment_id": m.segs[0].id, "meeting_id": m.id, "meeting_title": m.title, "text": "kutipan", "speaker": "Pembicara 1"} for m in meetings]
    db.add(ChatMessage(session_id=session_id, role="assistant", content="Jawaban", citations=cites))
    db.flush()


def test_history_drops_citations_of_meetings_the_user_can_no_longer_see(client, db, member, other_member):
    # Temuan review S11.1: riwayat Comi masih menampilkan kutipan dan judul rapat yang sudah tak boleh dilihat.
    mine = make(db, member, "Terlihat", MON, texts=["a"])
    theirs = make(db, other_member, "Rahasia", MON, texts=["b"], participants=[member])
    c = as_user(client, member)
    s = start(c)
    _answer_citing(db, s["id"], mine, theirs)
    from metups.db.models import MeetingParticipant

    db.query(MeetingParticipant).filter_by(meeting_id=theirs.id, user_id=member.id).delete()  # member dilepas dari rapat kedua
    db.flush()
    cites = c.get(f"/api/chat/sessions/{s['id']}").json()["messages"][0]["citations"]
    assert [x["meeting_id"] for x in cites] == [mine.id]
    assert "Rahasia" not in str(cites)


def test_history_drops_citations_of_a_deleted_meeting_and_of_items_without_a_meeting(client, db, member):
    mine = make(db, member, "Dihapus", MON, texts=["a"])
    c = as_user(client, member)
    s = start(c)
    _answer_citing(db, s["id"], mine)
    db.add(ChatMessage(session_id=s["id"], role="assistant", content="Lama", citations=[{"segment_id": 1}]))  # tanpa meeting_id: tak bisa diverifikasi
    db.delete(mine)
    db.flush()
    messages = c.get(f"/api/chat/sessions/{s['id']}").json()["messages"]
    assert [m["citations"] for m in messages] == [[], []]


def test_a_message_without_citations_keeps_null(client, db, member):
    c = as_user(client, member)
    s = start(c)
    db.add(ChatMessage(session_id=s["id"], role="user", content="Halo"))
    db.flush()
    assert c.get(f"/api/chat/sessions/{s['id']}").json()["messages"][0]["citations"] is None


def test_other_users_and_even_admins_get_404_on_someone_elses_session(client, db, member, other_member, admin):
    s = start(as_user(client, member))
    use_llm(client, FakeLLM(["Halo."]))
    for who in (other_member, admin):
        c = as_user(client, who)
        assert c.get(f"/api/chat/sessions/{s['id']}").status_code == 404
        assert ask(c, s["id"], "hai").status_code == 404
    assert db.query(ChatMessage).filter_by(session_id=s["id"]).count() == 0


def test_anonymous_gets_401_everywhere(client):
    for method, url in [("get", "/api/chat/sessions"), ("post", "/api/chat/sessions"), ("get", "/api/chat/sessions/1"), ("post", "/api/chat/sessions/1/messages")]:
        assert getattr(client, method)(url).status_code == 401


def test_posting_without_the_csrf_header_is_refused(client, member):
    c = as_user(client, member)
    s = start(c)
    use_llm(client, FakeLLM(["Halo."]))
    assert c.post(f"/api/chat/sessions/{s['id']}/messages", json={"content": "hai"}).status_code == 403


@pytest.mark.parametrize("content", ["", "   ", "x" * 2001])
def test_bad_content_is_rejected_before_any_streaming(client, member, content):
    c = as_user(client, member)
    s = start(c)
    use_llm(client, FakeLLM(["Halo."]))
    assert ask(c, s["id"], content).status_code == 422


# --- SSE ------------------------------------------------------------------------------------------------

def test_message_streams_sse_events_in_order_and_is_stored(client, db, member, other_member):
    m = make(db, member, "Sinkron", MON, ["Naikkan kuota server uji", "Rilis digeser ke Jumat"], participants=[other_member], summary=recap)
    c = as_user(client, member)
    s = start(c)
    use_llm(client, FakeLLM([tool_reply(("search_transcript", {"query": "kuota"})), f"Kuota naik [S{m.segs[0].id}]."]))
    r = ask(c, s["id"], "Apa soal kuota?")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    assert r.headers["cache-control"] == "no-cache, no-transform" and r.headers["x-accel-buffering"] == "no"  # no-transform: proksi tak boleh mengompres (menahan) aliran
    events = parse_sse(r.text)
    assert [e for e, _ in events if e != "delta"] == ["thinking", "tool", "citations", "done"]
    done = dict(events)["done"]
    assert db.get(ChatMessage, done["message_id"]).content == f"Kuota naik [S{m.segs[0].id}]."
    assert [x["role"] for x in c.get(f"/api/chat/sessions/{s['id']}").json()["messages"]] == ["user", "assistant"]


def test_the_llm_is_told_who_is_asking_from_the_session_not_the_request(client, db, member):
    c = as_user(client, member)
    s = start(c)
    llm = FakeLLM(["Halo."])
    use_llm(client, llm)
    r = c.post(f"/api/chat/sessions/{s['id']}/messages", json={"content": "Halo", "user_id": 999}, headers=csrf_headers(c))
    assert r.status_code == 200 and f"id {member.id}" in llm.requests[0]["messages"][0]["content"] and "999" not in llm.requests[0]["messages"][0]["content"]


def test_an_unconfigured_llm_streams_an_honest_error_event_not_a_500(client, db, member):
    c = as_user(client, member)
    s = start(c)
    use_llm(client, FakeLLM([LLMNotConfigured("LLM belum dikonfigurasi.")]))
    events = parse_sse(ask(c, s["id"], "Halo").text)
    assert [e for e, _ in events] == ["thinking", "error"] and events[1][1]["code"] == "llm_not_configured"


def test_the_default_llm_is_the_demo_llm_in_demo_mode_and_the_saved_setting_otherwise(db, monkeypatch):
    from metups.providers.demo import DemoLLM
    from metups.services.settings import UnconfiguredLLM

    monkeypatch.setenv("PROVIDERS_MODE", "demo")
    get_settings.cache_clear()
    assert isinstance(chat_router.chat_llm(db), DemoLLM)
    monkeypatch.setenv("PROVIDERS_MODE", "real")
    get_settings.cache_clear()
    assert isinstance(chat_router.chat_llm(db), UnconfiguredLLM)  # belum ada pengaturan LLM di basis data uji
    get_settings.cache_clear()
