import re

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from metups.db.models import User, VoiceProfile
from metups.errors import Conflict, NotFound
from metups.security.passwords import hash_password
from metups.security.sessions import revoke_user_sessions

MIN_PASSWORD = 8
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(raw: str) -> str:
    email = raw.strip().lower()
    if not _EMAIL.match(email):
        raise ValueError("Format email tidak valid.")
    return email


def create_user(db: Session, email: str, name: str, password: str, role: str = "member") -> User:
    email = normalize_email(email)
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Kata sandi minimal {MIN_PASSWORD} karakter.")
    if db.scalar(select(exists().where(User.email == email))):
        raise Conflict("Email sudah terdaftar.")
    user = User(email=email, name=name.strip(), password_hash=hash_password(password), role=role)
    db.add(user)
    db.flush()
    return user


def get_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise NotFound("Anggota tidak ditemukan.")
    return user


def update_user(
    db: Session,
    user: User,
    *,
    name: str | None = None,
    role: str | None = None,
    active: bool | None = None,
    password: str | None = None,
) -> User:
    loses_admin = user.role == "admin" and user.active and (role == "member" or active is False)
    if loses_admin and _active_admin_count(db) <= 1:
        raise Conflict("Harus tersisa minimal satu admin aktif.")
    if name is not None:
        user.name = name.strip()
    if role is not None:
        user.role = role
    if active is not None:
        user.active = active
    if password is not None:
        if len(password) < MIN_PASSWORD:
            raise ValueError(f"Kata sandi minimal {MIN_PASSWORD} karakter.")
        user.password_hash = hash_password(password)
    if active is False or password is not None:
        revoke_user_sessions(db, user.id)
    db.flush()
    return user


def _active_admin_count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.active))


def list_users(db: Session) -> list[User]:
    return list(db.scalars(select(User).order_by(User.name, User.id)))


def has_voice(db: Session, user_id: int) -> bool:
    return bool(db.scalar(select(exists().where(VoiceProfile.user_id == user_id))))
