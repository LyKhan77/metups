import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from metups.db.models import AuthSession, User

COOKIE = "metups_session"


def _digest(token: str) -> str:
    # Basis data hanya menyimpan hash token: bocornya tabel tidak memberi sesi yang bisa dipakai.
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Session, user: User, days: int) -> tuple[str, AuthSession]:
    token = secrets.token_urlsafe(32)
    row = AuthSession(
        id=_digest(token),
        user_id=user.id,
        expires_at=datetime.now(UTC) + timedelta(days=days),
        csrf_token=secrets.token_urlsafe(32),
    )
    db.add(row)
    return token, row


def find_session(db: Session, token: str) -> AuthSession | None:
    row = db.get(AuthSession, _digest(token))
    if row is None or row.expires_at <= datetime.now(UTC):
        return None
    return row


def revoke_session(db: Session, row: AuthSession) -> None:
    db.delete(row)


def revoke_user_sessions(db: Session, user_id: int) -> None:
    db.execute(delete(AuthSession).where(AuthSession.user_id == user_id))
