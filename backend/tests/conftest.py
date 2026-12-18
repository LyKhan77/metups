import os
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("SECRET_KEY", "test-secret-key-" + "x" * 32)

from helpers import PASSWORD, login  # noqa: E402
from metups.api.app import create_app  # noqa: E402
from metups.config import get_settings  # noqa: E402
from metups.db.session import get_session  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_TEST_DB = "postgresql+psycopg://metups:metups@localhost:5433/metups_test"


@pytest.fixture
def client(request):
    """TestClient; sesi DB-nya adalah fixture `db`, dibuat malas agar tes tanpa DB (health) tidak butuh Postgres."""
    get_settings.cache_clear()
    app = create_app()

    def _session():
        yield request.getfixturevalue("db")

    app.dependency_overrides[get_session] = _session
    with TestClient(app) as c:
        yield c
    get_settings.cache_clear()


@pytest.fixture(scope="session")
def test_db_url() -> str:
    return os.environ.get("TEST_DATABASE_URL", DEFAULT_TEST_DB)


@pytest.fixture(scope="session")
def engine(test_db_url):
    """Engine ke basis data uji dengan skema dibangun dari migrasi, sekali per sesi tes."""
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, text
    from sqlalchemy.engine import make_url
    from sqlalchemy.exc import OperationalError

    if not (make_url(test_db_url).database or "").endswith("_test"):
        pytest.exit("TEST_DATABASE_URL harus menunjuk basis data berakhiran _test (skema akan dihapus).", returncode=2)

    eng = create_engine(test_db_url)
    try:
        with eng.begin() as conn:
            conn.execute(text("DROP SCHEMA public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    except OperationalError as e:
        pytest.fail(f"Basis data uji tidak terjangkau; jalankan `docker compose up -d db`.\n{e}")

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", test_db_url)
    command.upgrade(cfg, "head")
    yield eng
    eng.dispose()


@pytest.fixture
def db(engine):
    """Sesi bertransaksi yang di-rollback; commit di kode uji menjadi savepoint."""
    from sqlalchemy.orm import Session

    conn = engine.connect()
    trans = conn.begin()
    session = Session(bind=conn, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        trans.rollback()
        conn.close()


def _make_user(db, email: str, role: str = "member", active: bool = True):
    from metups.security.passwords import hash_password
    from metups.db.models import User

    u = User(email=email, name=email.split("@")[0].title(), password_hash=hash_password(PASSWORD), role=role, active=active)
    db.add(u)
    db.flush()
    return u


@pytest.fixture
def user(db):
    from metups.db.models import User

    u = User(email="budi@example.test", name="Budi", password_hash="x", role="member")
    db.add(u)
    db.flush()
    return u


@pytest.fixture
def meeting(db, user):
    from metups.db.models import Meeting

    m = Meeting(title="Sinkronisasi mingguan", started_at=datetime(2026, 12, 14, 3, 0, tzinfo=UTC), created_by=user.id)
    db.add(m)
    db.flush()
    return m


@pytest.fixture
def member(db):
    return _make_user(db, "member@example.test")


@pytest.fixture
def other_member(db):
    return _make_user(db, "other@example.test")


@pytest.fixture
def admin(db):
    return _make_user(db, "admin@example.test", role="admin")


@pytest.fixture
def inactive_user(db):
    return _make_user(db, "nonaktif@example.test", active=False)


@pytest.fixture
def logged_in_member(client, member):
    assert login(client, member).status_code == 200
    return member


@pytest.fixture
def logged_in_admin(client, admin):
    assert login(client, admin).status_code == 200
    return admin


@pytest.fixture
def db_factory(engine):
    """Sesi independen yang benar-benar commit (untuk uji konkurensi antar koneksi). Semua data dibersihkan sesudahnya."""
    from sqlalchemy import text
    from sqlalchemy.orm import Session

    made: list[Session] = []

    def make() -> Session:
        s = Session(engine)
        made.append(s)
        return s

    yield make
    for s in made:
        s.close()
    with engine.begin() as conn:
        conn.execute(text("TRUNCATE users, app_settings RESTART IDENTITY CASCADE"))


def pytest_collection_modifyitems(config, items):
    """Tes bertanda `gpu` butuh model dan perangkat nyata: dilewati kecuali dipilih lewat `-m gpu`."""
    if "gpu" in (config.getoption("-m") or ""):
        return
    skip = pytest.mark.skip(reason="butuh GPU dan model nyata; jalankan dengan -m gpu")
    for item in items:
        if "gpu" in item.keywords:
            item.add_marker(skip)
