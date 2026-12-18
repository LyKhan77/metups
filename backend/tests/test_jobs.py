import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from helpers import PASSWORD, login
from sqlalchemy import select, text

from metups.config import get_settings
from metups.db.models import Job, Meeting, User
from metups.errors import Conflict
from metups.pipeline.jobs import claim_next, enqueue, job_status, requeue_stale, run_job
from metups.pipeline.stages import StageContext
from metups.services.meetings import create_meeting
from metups.worker import process_one

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


# --- tahap palsu ---------------------------------------------------------------------

class Spy:
    def __init__(self, name, log, max_attempts=1):
        self.name, self.max_attempts, self.log = name, max_attempts, log

    def run(self, ctx: StageContext) -> None:
        self.log.append((self.name, ctx.meeting.status, ctx.workdir.is_dir()))


class Boom:
    def __init__(self, name, max_attempts):
        self.name, self.max_attempts, self.calls = name, max_attempts, 0

    def run(self, ctx):
        self.calls += 1
        raise RuntimeError("boom")


class Flaky:
    def __init__(self, name, fail_times, max_attempts=3):
        self.name, self.max_attempts, self.fail_times, self.calls = name, max_attempts, fail_times, 0

    def run(self, ctx):
        self.calls += 1
        if self.calls <= self.fail_times:
            raise RuntimeError("belum siap")


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def owner(member):
    return member


@pytest.fixture
def job(db, owner):
    m = create_meeting(db, owner, "Rapat job", NOW, [])
    j = enqueue(db, m.id)
    db.commit()
    return j


# --- antrean ----------------------------------------------------------------------------

def test_enqueue_refuses_a_second_active_job(db, job):
    with pytest.raises(Conflict):
        enqueue(db, job.meeting_id)


def seed_committed_job(factory):
    s = factory()
    u = User(email="a@example.test", name="A", password_hash="x", role="member")
    s.add(u)
    s.flush()
    m = create_meeting(s, u, "Rapat", NOW, [])
    j = enqueue(s, m.id)
    s.commit()
    return j.id


def test_claim_is_exclusive(db_factory):
    seed_committed_job(db_factory)
    a, b = claim_next(db_factory()), claim_next(db_factory())
    assert (a is None) != (b is None)


def test_claim_marks_job_running_with_lock_time(db_factory):
    seed_committed_job(db_factory)
    j = claim_next(db_factory())
    assert j.state == "running" and j.locked_at is not None


def test_claim_skips_a_row_locked_by_another_worker_instead_of_waiting(db_factory):
    jid = seed_committed_job(db_factory)
    holder = db_factory()
    holder.execute(select(Job).where(Job.id == jid).with_for_update())  # worker A sedang mengunci baris ini
    other = db_factory()
    other.execute(text("SET lock_timeout = '2s'"))  # bila menunggu, tes gagal alih-alih menggantung
    t0 = time.monotonic()
    assert claim_next(other) is None
    assert time.monotonic() - t0 < 1.5
    holder.rollback()
    assert claim_next(db_factory()).id == jid


def test_claim_takes_oldest_queued_job_and_ignores_finished_ones(db_factory):
    s = db_factory()
    u = User(email="a@example.test", name="A", password_hash="x", role="member")
    s.add(u)
    s.flush()
    ids = []
    for i in range(3):
        m = create_meeting(s, u, f"R{i}", NOW, [])
        ids.append(enqueue(s, m.id).id)
        s.commit()
    s.get(Job, ids[0]).state = "done"
    s.commit()
    assert claim_next(db_factory()).id == ids[1]


def test_claim_returns_none_when_queue_is_empty(db_factory):
    assert claim_next(db_factory()) is None


def test_requeue_stale_gives_crashed_jobs_back_but_not_fresh_ones(db, job):
    job.state, job.locked_at, job.stage = "running", datetime.now(UTC) - timedelta(hours=2), "transcribe"
    db.commit()
    assert requeue_stale(db, timedelta(minutes=30)) == 1
    db.refresh(job)
    assert job.state == "queued" and job.stage == "transcribe"  # lanjut dari tahap yang terhenti
    job.state, job.locked_at = "running", datetime.now(UTC)
    db.commit()
    assert requeue_stale(db, timedelta(minutes=30)) == 0


# --- runner tahap -----------------------------------------------------------------------

def test_stages_run_in_order_and_the_job_finishes(db, job):
    log = []
    run_job(db, job, [Spy("convert", log), Spy("transcribe", log), Spy("align", log)])
    assert [n for n, *_ in log] == ["convert", "transcribe", "align"]
    assert (job.state, job.progress, job.stage, job.error) == ("done", 1.0, None, None)
    assert job.meeting.status == "done"


def test_meeting_is_processing_and_workdir_exists_while_a_stage_runs(db, job):
    log = []
    run_job(db, job, [Spy("convert", log)])
    assert log == [("convert", "processing", True)]


def test_workdir_is_removed_after_success(db, job, data_dir):
    run_job(db, job, [Spy("convert", [])])
    assert not (data_dir / "work" / str(job.meeting_id)).exists()


def test_resume_skips_done_stages(db, job):
    log = []
    job.stage = "diarize"
    run_job(db, job, [Spy("convert", log), Spy("transcribe", log), Spy("diarize", log)])
    assert [n for n, *_ in log] == ["diarize"]


def test_retries_then_fails(db, job):
    boom = Boom("transcribe", max_attempts=3)
    run_job(db, job, [boom])
    assert (job.state, job.attempts, boom.calls) == ("failed", 3, 3)
    assert "boom" in job.error and "transcribe" in job.error
    assert job.meeting.status == "failed"


def test_llm_stage_uses_two_attempts(db, job):
    run_job(db, job, [Boom("summarize", max_attempts=2)])
    assert job.attempts == 2


def test_flaky_stage_recovers_and_attempts_reset_for_the_next_stage(db, job):
    flaky, log = Flaky("transcribe", fail_times=2), []
    run_job(db, job, [flaky, Spy("align", log)])
    assert (job.state, flaky.calls) == ("done", 3)
    assert job.attempts == 1  # tahap terakhir berhasil pada percobaan pertamanya


def test_failure_keeps_earlier_stages_done_and_resumes_at_the_failed_one(db, job):
    first, log = Boom("transcribe", max_attempts=1), []
    run_job(db, job, [Spy("convert", log), first])
    assert job.state == "failed" and job.stage == "transcribe" and job.progress == pytest.approx(0.5)
    log.clear()
    run_job(db, job, [Spy("convert", log), Spy("transcribe", log)])
    assert [n for n, *_ in log] == ["transcribe"] and job.state == "done" and job.error is None


def test_workdir_is_kept_after_failure_so_resume_can_reuse_it(db, job, data_dir):
    run_job(db, job, [Boom("transcribe", max_attempts=1)])
    assert (data_dir / "work" / str(job.meeting_id)).is_dir()


def test_stage_writes_are_rolled_back_when_the_stage_fails(db, job):
    class Dirty:
        name, max_attempts = "dirty", 1

        def run(self, ctx):
            ctx.meeting.title = "ditulis sebagian"
            raise RuntimeError("gagal di tengah")

    run_job(db, job, [Dirty()])
    assert job.meeting.title == "Rapat job"


def test_an_empty_pipeline_finishes_immediately(db, job):
    run_job(db, job, [])
    assert job.state == "done"


# --- worker ------------------------------------------------------------------------------

def test_process_one_runs_a_queued_job_and_reports_idle_when_empty(db_factory):
    jid = seed_committed_job(db_factory)
    log = []
    assert process_one(db_factory, [Spy("convert", log)]) is True
    assert [n for n, *_ in log] == ["convert"]
    assert db_factory().get(Job, jid).state == "done"
    assert process_one(db_factory, [Spy("convert", log)]) is False


# --- status ------------------------------------------------------------------------------

def as_user(client, user):
    c = TestClient(client.app)
    assert login(c, user, PASSWORD).status_code == 200
    return c


def test_status_endpoint_for_participant_only(client, owner, other_member, job):
    assert as_user(client, other_member).get(f"/api/meetings/{job.meeting_id}/status").status_code == 404
    assert as_user(client, owner).get(f"/api/meetings/{job.meeting_id}/status").status_code == 200


def test_status_reports_state_stage_progress_and_error(client, db, owner, job):
    run_job(db, job, [Spy("convert", []), Boom("transcribe", max_attempts=1)])
    body = as_user(client, owner).get(f"/api/meetings/{job.meeting_id}/status").json()
    assert set(body) == {"state", "stage", "progress", "error"}
    assert (body["state"], body["stage"], body["progress"]) == ("failed", "transcribe", 0.5)
    assert "boom" in body["error"]


def test_status_before_any_job_is_none(client, db, owner):
    m = create_meeting(db, owner, "Belum ada audio", NOW, [])
    assert as_user(client, owner).get(f"/api/meetings/{m.id}/status").json() == {"state": "none", "stage": None, "progress": 0.0, "error": None}


def test_status_uses_the_latest_job(db, job):
    job.state = "failed"
    db.commit()
    newer = enqueue(db, job.meeting_id)
    db.commit()
    assert job_status(db, job.meeting_id)["state"] == "queued" and newer.id > job.id


def test_status_requires_login(client, job):
    assert client.get(f"/api/meetings/{job.meeting_id}/status").status_code == 401
