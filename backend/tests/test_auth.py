from datetime import UTC, datetime, timedelta

import pytest
from helpers import PASSWORD, create_user, csrf_headers, login
from sqlalchemy import select

from metups.cli import main as cli_main
from metups.config import get_settings
from metups.db.models import AuthSession, User, VoiceProfile
from metups.security.passwords import hash_password, verify_password
from metups.security.ratelimit import LoginRateLimiter


# --- kata sandi -------------------------------------------------------------

def test_password_hash_is_argon2id_and_verifies():
    h = hash_password(PASSWORD)
    assert h.startswith("$argon2id$") and verify_password(PASSWORD, h)
    assert not verify_password("salah", h)


def test_verify_password_returns_false_for_malformed_hash():
    assert verify_password(PASSWORD, "bukan-hash") is False


# --- login dan sesi -----------------------------------------------------------

def test_login_sets_httponly_cookie(client, member):
    r = login(client, member)
    cookie = r.headers["set-cookie"].lower()
    assert r.status_code == 200 and "httponly" in cookie and "samesite=lax" in cookie and "metups_session=" in cookie


def test_login_cookie_is_secure_when_configured(client, member, monkeypatch):
    monkeypatch.setenv("COOKIE_SECURE", "true")
    get_settings.cache_clear()
    assert "secure" in login(client, member).headers["set-cookie"].lower().split("; ")


def test_login_returns_profile_without_secrets(client, member):
    body = login(client, member).json()
    assert set(body) == {"id", "email", "name", "role", "locale", "csrf_token"} and body["role"] == "member"


def test_email_is_case_and_space_insensitive(client, member):
    r = client.post("/api/auth/login", json={"email": f"  {member.email.upper()} ", "password": PASSWORD})
    assert r.status_code == 200


def test_unknown_email_and_wrong_password_same_response(client, member):
    a = client.post("/api/auth/login", json={"email": "x@y.z", "password": "p"})
    b = client.post("/api/auth/login", json={"email": member.email, "password": "salah"})
    assert (a.status_code, a.json()) == (b.status_code, b.json()) == (401, a.json())


def test_inactive_user_cannot_login(client, inactive_user):
    assert login(client, inactive_user).status_code == 401


def test_session_token_is_not_stored_raw(client, db, member):
    login(client, member)
    token = client.cookies["metups_session"]
    assert db.get(AuthSession, token) is None
    assert db.scalar(select(AuthSession).where(AuthSession.user_id == member.id)) is not None


def test_me_requires_login_and_returns_csrf(client, logged_in_member):
    assert client.get("/api/me").json()["email"] == logged_in_member.email
    client.cookies.clear()
    assert client.get("/api/me").status_code == 401


def test_expired_session_is_rejected(client, db, logged_in_member):
    row = db.scalar(select(AuthSession).where(AuthSession.user_id == logged_in_member.id))
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db.flush()
    assert client.get("/api/me").status_code == 401


def test_logout_revokes_session(client, logged_in_member):
    token = client.cookies["metups_session"]
    assert client.post("/api/auth/logout", headers=csrf_headers(client)).status_code == 204
    client.cookies.set("metups_session", token)
    assert client.get("/api/me").status_code == 401


def test_logout_without_session_is_unauthenticated(client):
    assert client.post("/api/auth/logout").status_code == 401


# --- CSRF ---------------------------------------------------------------------

def test_post_without_csrf_rejected(client, logged_in_member):
    assert client.post("/api/auth/logout").status_code == 403


def test_post_with_wrong_csrf_rejected(client, logged_in_member):
    assert client.post("/api/auth/logout", headers={"X-CSRF-Token": "salah"}).status_code == 403


def test_safe_methods_need_no_csrf(client, logged_in_member):
    assert client.get("/api/users").status_code == 200


# --- pembatasan laju ------------------------------------------------------------

def test_login_rate_limited_after_5_failures(client, member):
    for _ in range(5):
        client.post("/api/auth/login", json={"email": member.email, "password": "salah"})
    assert client.post("/api/auth/login", json={"email": member.email, "password": "salah"}).status_code == 429
    assert login(client, member).status_code == 429  # sandi benar pun ditahan selama jendela


def test_rate_limit_is_per_email(client, member, other_member):
    for _ in range(5):
        client.post("/api/auth/login", json={"email": member.email, "password": "salah"})
    assert login(client, other_member).status_code == 200


def test_limiter_window_expires_and_success_resets():
    now = [1000.0]
    lim = LoginRateLimiter(max_failures=2, window_s=300, clock=lambda: now[0])
    lim.fail("k"); lim.fail("k")
    assert lim.blocked("k")
    now[0] += 301
    assert not lim.blocked("k")
    lim.fail("k"); lim.reset("k"); lim.fail("k")
    assert not lim.blocked("k")


# --- hak akses -------------------------------------------------------------------

def test_member_cannot_list_users(client, logged_in_member):
    assert client.get("/api/admin/users").status_code == 403


def test_admin_endpoints_require_login(client):
    assert client.get("/api/admin/users").status_code == 401


def test_users_directory_hides_email_and_hash(client, logged_in_member):
    rows = client.get("/api/users").json()
    assert rows and all(set(r) == {"id", "name", "has_voice"} for r in rows)


def test_users_directory_requires_login(client):
    assert client.get("/api/users").status_code == 401


def test_users_directory_lists_only_active_users_and_voice_flag(client, db, logged_in_member, other_member, inactive_user):
    db.add(VoiceProfile(user_id=other_member.id, embedding=[0.1, 0.2], sample_count=1))
    db.flush()
    rows = {r["id"]: r for r in client.get("/api/users").json()}
    assert inactive_user.id not in rows and rows[other_member.id]["has_voice"] is True
    assert rows[logged_in_member.id]["has_voice"] is False


# --- manajemen anggota (admin) ----------------------------------------------------

def test_admin_creates_user_who_can_login(client, logged_in_admin):
    r = create_user(client, email="Baru@Example.Test")
    assert r.status_code == 201 and r.json()["email"] == "baru@example.test" and "password" not in str(r.json())
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"email": "baru@example.test", "password": PASSWORD}).status_code == 200


def test_duplicate_email_rejected(client, logged_in_admin, member):
    assert create_user(client, email=member.email).status_code == 409


def test_short_password_rejected(client, logged_in_admin):
    assert create_user(client, password="pendek").status_code == 422


def test_invalid_email_rejected(client, logged_in_admin):
    assert create_user(client, email="bukan-email").status_code == 422


def test_admin_lists_users_with_role_and_status(client, logged_in_admin, member):
    rows = {r["email"]: r for r in client.get("/api/admin/users").json()}
    assert rows[member.email]["role"] == "member" and rows[member.email]["active"] is True
    assert all("password_hash" not in r for r in rows.values())


def test_deactivating_user_ends_their_session(client, db, logged_in_admin, member):
    from fastapi.testclient import TestClient

    other = TestClient(client.app)
    assert login(other, member).status_code == 200
    r = client.patch(f"/api/admin/users/{member.id}", json={"active": False}, headers=csrf_headers(client))
    assert r.status_code == 200 and other.get("/api/me").status_code == 401


def test_admin_can_reset_password(client, db, logged_in_admin, member):
    r = client.patch(f"/api/admin/users/{member.id}", json={"password": "sandi-baru-456"}, headers=csrf_headers(client))
    assert r.status_code == 200
    client.cookies.clear()
    assert login(client, member).status_code == 401
    assert client.post("/api/auth/login", json={"email": member.email, "password": "sandi-baru-456"}).status_code == 200


def test_cannot_demote_or_deactivate_last_admin(client, logged_in_admin):
    h = csrf_headers(client)
    assert client.patch(f"/api/admin/users/{logged_in_admin.id}", json={"role": "member"}, headers=h).status_code == 409
    assert client.patch(f"/api/admin/users/{logged_in_admin.id}", json={"active": False}, headers=h).status_code == 409


def test_patch_unknown_user_is_404(client, logged_in_admin):
    assert client.patch("/api/admin/users/999999", json={"name": "X"}, headers=csrf_headers(client)).status_code == 404


# --- CLI ---------------------------------------------------------------------------

def test_cli_create_admin(db, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    assert cli_main(["create-admin", "--email", "Root@Example.Test", "--name", "Root"], session=db) == 0
    u = db.scalar(select(User).where(User.email == "root@example.test"))
    assert u.role == "admin" and u.active and verify_password(PASSWORD, u.password_hash)


def test_cli_create_admin_rejects_duplicate(db, admin, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    assert cli_main(["create-admin", "--email", admin.email, "--name", "Lagi"], session=db) == 1


@pytest.mark.parametrize("sandi", ["", "pendek"])
def test_cli_create_admin_rejects_weak_password(db, monkeypatch, sandi):
    monkeypatch.setenv("ADMIN_PASSWORD", sandi)
    assert cli_main(["create-admin", "--email", "w@example.test", "--name", "W"], session=db) == 1


def test_cli_create_admin_without_a_name_is_john_doe(db, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    assert cli_main(["create-admin", "--email", "john.doe@example.test"], session=db) == 0
    assert db.scalar(select(User).where(User.email == "john.doe@example.test")).name == "John Doe"


def test_cli_create_admin_still_requires_an_email(db, monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    with pytest.raises(SystemExit):
        cli_main(["create-admin", "--name", "John Doe"], session=db)


def test_limiter_memory_does_not_grow_with_attacker_keys():
    """Penyerang tanpa login bisa mengirim email acak tanpa batas: kunci yang tak lagi diblokir tak boleh menumpuk."""
    now = [1000.0]
    lim = LoginRateLimiter(max_failures=5, window_s=300, clock=lambda: now[0])
    for i in range(500):
        assert not lim.blocked(f"tak-dikenal-{i}")  # hanya memeriksa: tidak mencatat apa pun
    assert len(lim) == 0
    for i in range(500):
        lim.fail(f"acak-{i}")
    assert len(lim) == 500
    now[0] += 301  # semua kegagalan itu sudah lewat jendela
    lim.fail("baru")
    assert len(lim) == 1
