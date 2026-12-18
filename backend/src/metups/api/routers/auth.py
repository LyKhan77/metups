from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.config import Settings, get_settings
from metups.db.models import User
from metups.db.session import get_session
from metups.errors import TooManyRequests, Unauthenticated
from metups.security.passwords import hash_password, verify_password
from metups.security.sessions import COOKIE, create_session, revoke_session

router = APIRouter()

# Hash palsu agar waktu respons email tak dikenal sama dengan sandi salah (tidak membocorkan email terdaftar).
_DUMMY_HASH = hash_password("tidak-dipakai")
_BAD_CREDENTIALS = "Email atau kata sandi salah."


class LoginIn(BaseModel):
    email: str
    password: str


class MePatch(BaseModel):
    locale: Literal["id", "en"]


def _profile(user: User, csrf_token: str) -> dict:
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role, "locale": user.locale, "csrf_token": csrf_token}


@router.post("/auth/login")
def login(
    body: LoginIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    limiter = request.app.state.login_limiter
    # shortcut: di belakang proxy semua IP tampak sama; kunci tetap per email sehingga batas per akun berlaku
    key = f"{body.email.strip().lower()}|{request.client.host if request.client else '-'}"
    if limiter.blocked(key):
        raise TooManyRequests("Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.")

    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not (user and ok and user.active):
        limiter.fail(key)
        raise Unauthenticated(_BAD_CREDENTIALS)

    limiter.reset(key)
    token, row = create_session(db, user, settings.session_days)
    db.commit()
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="lax", secure=settings.cookie_secure,
        max_age=settings.session_days * 86400, path="/",
    )
    return _profile(user, row.csrf_token)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_session), _: User = Depends(current_user)):
    revoke_session(db, request.state.auth_session)
    db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.get("/me")
def me(request: Request, user: User = Depends(current_user)):
    return _profile(user, request.state.auth_session.csrf_token)


@router.patch("/me")
def patch_me(body: MePatch, request: Request, db: Session = Depends(get_session), user: User = Depends(current_user)):
    """Pengguna hanya mengubah pengaturan pribadinya (kini: bahasa antarmuka); nama, peran, dan sandi lewat admin."""
    user.locale = body.locale
    db.commit()
    return _profile(user, request.state.auth_session.csrf_token)
