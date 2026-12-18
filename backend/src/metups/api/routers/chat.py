from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.config import get_settings
from metups.db.models import ChatMessage, ChatSession, Meeting, User
from metups.db.session import get_session
from metups.errors import NotFound
from metups.providers.base import LLMClient
from metups.providers.demo import DemoLLM
from metups.services.assistant.agent import run_agent
from metups.services.settings import llm_or_unconfigured
from metups.services.visibility import visible_meeting_ids

router = APIRouter(prefix="/chat")

SESSION_LIST_LIMIT = 50


def chat_llm(db: Session = Depends(get_session)) -> LLMClient:
    """Mode demo: LLM demo; selain itu pengaturan LLM admin (belum diatur = klien yang gagal dengan pesan jelas, bukan 500)."""
    return DemoLLM() if get_settings().providers_mode == "demo" else llm_or_unconfigured(db)


def app_today() -> date:
    return datetime.now(ZoneInfo(get_settings().tz)).date()


class SessionOut(BaseModel):
    id: int
    title: str
    created_at: datetime


class MessageOut(BaseModel):
    id: int
    role: str
    content: str
    citations: list | None
    created_at: datetime


class SessionDetail(SessionOut):
    messages: list[MessageOut]


class MessageIn(BaseModel):
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


def _owned(db: Session, user: User, session_id: int) -> ChatSession:
    """Percakapan hanya milik pembuatnya: orang lain, termasuk admin, mendapat 404."""
    found = db.scalar(select(ChatSession).where(ChatSession.id == session_id, ChatSession.user_id == user.id))
    if found is None:
        raise NotFound("Percakapan tidak ditemukan.")
    return found


@router.post("/sessions", status_code=201)
def create_session(db: Session = Depends(get_session), user: User = Depends(current_user)) -> SessionOut:
    s = ChatSession(user_id=user.id)
    db.add(s)
    db.commit()
    db.refresh(s)
    return SessionOut(id=s.id, title=s.title, created_at=s.created_at)


@router.get("/sessions")
def list_sessions(db: Session = Depends(get_session), user: User = Depends(current_user)) -> list[SessionOut]:
    rows = db.scalars(select(ChatSession).where(ChatSession.user_id == user.id).order_by(ChatSession.id.desc()).limit(SESSION_LIST_LIMIT))
    return [SessionOut(id=s.id, title=s.title, created_at=s.created_at) for s in rows]


@router.get("/sessions/{session_id}")
def get_session_detail(session_id: int, db: Session = Depends(get_session), user: User = Depends(current_user)) -> SessionDetail:
    s = _owned(db, user, session_id)
    messages = list(db.scalars(select(ChatMessage).where(ChatMessage.session_id == s.id).order_by(ChatMessage.id)))
    # Kutipan tersimpan apa adanya (teks ucapan, judul rapat). Rapat yang sejak itu dihapus atau tak lagi terlihat tak boleh muncul lagi;
    # butir tanpa meeting_id tak bisa diverifikasi dan dibuang. Teks jawaban itu sendiri tak bisa dibersihkan.
    cited = {c.get("meeting_id") for m in messages for c in (m.citations or []) if isinstance(c, dict)}
    visible = set(db.scalars(select(Meeting.id).where(Meeting.id.in_([i for i in cited if isinstance(i, int)]), Meeting.id.in_(visible_meeting_ids(user)))))
    return SessionDetail(
        id=s.id,
        title=s.title,
        created_at=s.created_at,
        messages=[MessageOut(id=m.id, role=m.role, content=m.content, citations=None if m.citations is None else [c for c in m.citations if isinstance(c, dict) and c.get("meeting_id") in visible], created_at=m.created_at) for m in messages],
    )


@router.post("/sessions/{session_id}/messages")
def post_message(
    session_id: int,
    body: MessageIn,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    llm: LLMClient = Depends(chat_llm),
    today: date = Depends(app_today),
) -> StreamingResponse:
    _owned(db, user, session_id)  # 404 sebelum aliran dimulai
    mode = get_settings().comi_mode

    def stream():
        # Sesi DB dari dependensi tetap hidup selama aliran (FastAPI menutupnya setelah respons terkirim).
        for event in run_agent(db, llm, user, session_id, body.content, today, mode):
            yield event.encode()

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
