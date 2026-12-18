import hmac

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from metups.db.models import User
from metups.db.session import get_session
from metups.errors import Forbidden, Unauthenticated
from metups.security.sessions import COOKIE, find_session

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def current_user(request: Request, db: Session = Depends(get_session)) -> User:
    """Pengguna dari cookie sesi. Semua aksi terautentikasi lewat sini, jadi CSRF diperiksa di sini
    untuk setiap metode yang mengubah data (login tidak memakai dependensi ini)."""
    token = request.cookies.get(COOKIE)
    session = find_session(db, token) if token else None
    user = db.get(User, session.user_id) if session else None
    if session is None or user is None or not user.active:
        raise Unauthenticated("Silakan masuk terlebih dahulu.")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get("X-CSRF-Token", "")
        if not hmac.compare_digest(sent.encode(), session.csrf_token.encode()):
            raise Forbidden("Token CSRF tidak valid.")
    request.state.auth_session = session
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise Forbidden("Hanya admin yang boleh melakukan ini.")
    return user
