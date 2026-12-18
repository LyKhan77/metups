"""Bahasa antarmuka per pengguna: `users.locale` ("id" atau "en"), dibaca di profil dan diubah lewat `PATCH /api/me`."""
import pytest
from helpers import PASSWORD, csrf_headers, login

from metups.db.models import User


def patch_me(client, body, headers=True):
    return client.patch("/api/me", json=body, headers=csrf_headers(client) if headers else {})


def test_a_new_account_defaults_to_indonesian(client, member):
    assert login(client, member).json()["locale"] == "id"
    assert client.get("/api/me").json()["locale"] == "id"


def test_a_user_can_switch_to_english_and_it_sticks_across_sessions(client, db, member):
    login(client, member)
    r = patch_me(client, {"locale": "en"})
    assert r.status_code == 200 and r.json()["locale"] == "en"
    db.expire_all()
    assert db.get(User, member.id).locale == "en"
    client.cookies.clear()
    assert login(client, member).json()["locale"] == "en"  # tersimpan di akun, bukan di sesi


@pytest.mark.parametrize("locale", ["fr", "ID", "", "id-ID", "ms"])
def test_only_indonesian_and_english_are_accepted(client, db, member, locale):
    login(client, member)
    assert patch_me(client, {"locale": locale}).status_code == 422
    db.expire_all()
    assert db.get(User, member.id).locale == "id"


def test_changing_the_locale_needs_the_csrf_token_and_a_session(client, member):
    login(client, member)
    assert patch_me(client, {"locale": "en"}, headers=False).status_code == 403
    client.cookies.clear()
    assert client.patch("/api/me", json={"locale": "en"}).status_code == 401


def test_a_user_changes_only_their_own_locale(client, db, member, other_member):
    login(client, member)
    patch_me(client, {"locale": "en"})
    db.expire_all()
    assert db.get(User, other_member.id).locale == "id"


def test_the_profile_keeps_exposing_no_secrets(client, member):
    assert set(login(client, member).json()) == {"id", "email", "name", "role", "locale", "csrf_token"}
    assert PASSWORD not in str(client.get("/api/me").json())
