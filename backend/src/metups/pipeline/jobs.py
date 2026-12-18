import shutil
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import exists, select, update
from sqlalchemy.orm import Session

from metups.config import Settings, get_settings
from metups.db.models import Job
from metups.errors import Conflict
from metups.pipeline.stages import Stage, StageContext

ACTIVE_STATES = ("queued", "running")
ERROR_MAX = 500


def enqueue(db: Session, meeting_id: int, kind: str = "process") -> Job:
    """Menambah job ke antrean. Hanya satu job aktif per rapat; selebihnya Conflict."""
    if db.scalar(select(exists().where(Job.meeting_id == meeting_id, Job.state.in_(ACTIVE_STATES)))):
        raise Conflict("Rapat ini sedang diproses atau menunggu giliran.")
    job = Job(meeting_id=meeting_id, kind=kind)
    db.add(job)
    db.flush()
    return job


def claim_next(db: Session) -> Job | None:
    """Mengambil job tertua yang antre. `SKIP LOCKED` membuat banyak worker tak saling menunggu dan tak pernah mengambil job yang sama."""
    job = db.scalar(select(Job).where(Job.state == "queued").order_by(Job.id).with_for_update(skip_locked=True).limit(1))
    if job is None:
        db.rollback()  # akhiri transaksi; worker yang menganggur tak menahan koneksi
        return None
    job.state = "running"
    job.locked_at = datetime.now(UTC)
    db.commit()
    return job


def requeue_stale(db: Session, timeout: timedelta) -> int:
    """Job `running` yang sudah lama tak bergerak (worker mati) dikembalikan ke antrean; `stage` dipertahankan agar lanjut dari sana."""
    result = db.execute(
        update(Job).where(Job.state == "running", Job.locked_at < datetime.now(UTC) - timeout).values(state="queued", locked_at=None)
    )
    db.commit()
    return result.rowcount


def run_job(db: Session, job: Job, stages: list[Stage], settings: Settings | None = None, providers: Any = None) -> None:
    """Menjalankan tahap berurutan, melanjutkan dari `job.stage`. Tiap tahap dicoba maksimal `max_attempts` kali;
    tulisan sebuah percobaan yang gagal dibatalkan (rollback)."""
    settings = settings or get_settings()
    meeting = job.meeting
    names = [s.name for s in stages]
    start = names.index(job.stage) if job.stage in names else 0

    job.state, job.error = "running", None
    meeting.status = "processing"
    db.commit()

    workdir = settings.data_dir / "work" / str(meeting.id)
    workdir.mkdir(parents=True, exist_ok=True)
    ctx = StageContext(db=db, meeting=meeting, workdir=workdir, settings=settings, providers=providers)

    for index in range(start, len(stages)):
        stage = stages[index]
        job.stage, job.attempts = stage.name, 0
        db.commit()
        for attempt in range(1, stage.max_attempts + 1):
            job.attempts = attempt
            db.commit()
            try:
                stage.run(ctx)
                db.commit()
                break
            except Exception as exc:  # noqa: BLE001 - kegagalan tahap apa pun dicatat pada job, tidak boleh mematikan worker
                db.rollback()
                if attempt == stage.max_attempts:
                    job.state = "failed"
                    job.error = f"{stage.name}: {exc}"[:ERROR_MAX]
                    job.meeting.status = "failed"
                    db.commit()
                    return
        job.progress = (index + 1) / len(stages)
        db.commit()

    job.state, job.stage, job.progress, job.error = "done", None, 1.0, None
    meeting.status = "done"
    db.commit()
    shutil.rmtree(workdir, ignore_errors=True)


def job_status(db: Session, meeting_id: int) -> dict:
    job = db.scalar(select(Job).where(Job.meeting_id == meeting_id).order_by(Job.id.desc()).limit(1))
    if job is None:
        return {"state": "none", "stage": None, "progress": 0.0, "error": None}
    return {"state": job.state, "stage": job.stage, "progress": job.progress, "error": job.error}
