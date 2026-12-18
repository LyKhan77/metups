import logging
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import OperationalError

from metups import worker
from metups.config import get_settings
from metups.services.health import worker_last_seen


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()


def test_a_round_that_fails_is_logged_and_retried_instead_of_killing_the_worker(monkeypatch, caplog):
    """Basis data yang sebentar mati (restart saat pembaruan) tak boleh menghentikan worker selamanya."""
    outcomes = [OperationalError("SELECT 1", {}, Exception("failed to resolve host 'db'")), False, False]
    calls: list[int] = []
    sleeps: list[float] = []

    def fake_step(*args, **kwargs):
        calls.append(1)
        out = outcomes[len(calls) - 1]
        if isinstance(out, Exception):
            raise out
        return out

    monkeypatch.setattr(worker, "step", fake_step)
    monkeypatch.setattr(worker.time, "sleep", sleeps.append)
    monkeypatch.setattr(worker, "get_engine", lambda: object())
    with caplog.at_level(logging.ERROR, logger="metups.worker"):
        worker.main(max_loops=3)
    assert len(calls) == 3
    assert sleeps == [worker.RETRY_SECONDS, worker.IDLE_SECONDS, worker.IDLE_SECONDS]  # mundur setelah galat, lalu jeda biasa saat sepi
    assert any("putaran" in r.message.lower() for r in caplog.records)


def test_a_busy_round_does_not_sleep(monkeypatch):
    sleeps: list[float] = []
    monkeypatch.setattr(worker, "step", lambda *a, **k: True)
    monkeypatch.setattr(worker.time, "sleep", sleeps.append)
    monkeypatch.setattr(worker, "get_engine", lambda: object())
    worker.main(max_loops=2)
    assert sleeps == []


def test_the_first_step_beats_the_heart_and_an_idle_queue_returns_false(db_factory):
    timers = worker.Timers()
    assert worker.step(db_factory, None, timers, stages=lambda kind: []) is False
    assert worker_last_seen(db_factory()) is not None  # denyut pertama langsung tercatat, tak menunggu 30 detik
    assert timers.beat is not None and timers.sweep is not None and timers.purge is not None


def test_timers_make_the_slow_chores_wait_for_their_interval(db_factory, monkeypatch):
    timers = worker.Timers()
    clock = [1000.0]
    monkeypatch.setattr(worker.time, "monotonic", lambda: clock[0])
    beats: list[datetime] = []
    monkeypatch.setattr(worker, "record_heartbeat", lambda db, now: beats.append(now))
    worker.step(db_factory, None, timers, stages=lambda kind: [])
    clock[0] += worker.HEARTBEAT_EVERY - 1
    worker.step(db_factory, None, timers, stages=lambda kind: [])
    assert len(beats) == 1
    clock[0] += 2
    worker.step(db_factory, None, timers, stages=lambda kind: [])
    assert len(beats) == 2


def test_a_failing_side_chore_does_not_stop_the_job_loop(db_factory, monkeypatch, caplog):
    def broken(db, now):
        raise RuntimeError("disk penuh")

    monkeypatch.setattr(worker, "record_heartbeat", broken)
    with caplog.at_level(logging.ERROR, logger="metups.worker"):
        assert worker.step(db_factory, None, worker.Timers(), stages=lambda kind: []) is False
    assert any("Denyut worker gagal" in r.message for r in caplog.records)
