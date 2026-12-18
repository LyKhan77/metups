"""Worker pemrosesan: mengambil job dari antrean Postgres dan menjalankan pipeline.

Jalankan: python -m metups.worker
"""
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.session import get_engine
from metups.providers import LazyProviders
from metups.pipeline.jobs import claim_next, requeue_stale, run_job
from metups.pipeline.stages import Stage, stages_for
from metups.services import asr_settings
from metups.services.health import record_heartbeat
from metups.services.retention import purge_expired_audio
from metups.services.settings import get_retention_days

log = logging.getLogger("metups.worker")

IDLE_SECONDS = 2
RETRY_SECONDS = 10  # jeda setelah putaran gagal (mis. basis data belum kembali)
STALE_AFTER = timedelta(minutes=30)
STALE_CHECK_EVERY = 60
HEARTBEAT_EVERY = 30  # detik; admin melihat "terakhir terlihat" dari sini
HARDWARE_EVERY = 300  # detik; laporan perangkat disegarkan berkala
PURGE_EVERY = 3600  # detik; juga dijalankan sesudah tiap job selesai agar "hapus segera setelah transkrip jadi" benar-benar segera


def process_one(session_factory: Callable[[], Session], stages: list[Stage] | Callable[[str], list[Stage]], providers: Any = None) -> bool:
    """Mengerjakan satu job bila ada. `stages` berupa daftar tetap atau fungsi jenis job -> daftar tahap. True bila ada yang dikerjakan."""
    with session_factory() as db:
        job = claim_next(db)
        if job is None:
            return False
        log.info("mengerjakan job %s (rapat %s)", job.id, job.meeting_id)
        run_job(db, job, stages(job.kind) if callable(stages) else stages, providers=providers)
        log.info("job %s selesai dengan status %s", job.id, job.state)
        return True


def sweep_retention(session_factory: Callable[[], Session], now: datetime | None = None) -> int:
    """Satu putaran penghapusan audio yang kedaluwarsa menurut pengaturan admin; mengembalikan jumlah rapat yang diproses."""
    with session_factory() as db:
        purged = purge_expired_audio(db, now or datetime.now(UTC), get_retention_days(db))
        db.commit()
        return purged


def report_hardware(session_factory: Callable[[], Session]) -> None:
    """Melaporkan perangkat worker ke basis data (dibaca admin untuk rekomendasi model ASR)."""
    with session_factory() as db:
        hw = asr_settings.report_from_this_process(db, get_settings())
        db.commit()
    log.info("perangkat: %d CPU, RAM %d MB, GPU: %s", hw.cpu_count, hw.ram_total_mb, ", ".join(g.name for g in hw.gpus) or "tidak ada")


def service_downloads(session_factory: Callable[[], Session], downloader: Callable[[str], str] = asr_settings.download_files) -> bool:
    """Mengerjakan permintaan unduhan model yang menunggu. True bila ada yang dikerjakan."""
    with session_factory() as db:
        return asr_settings.run_pending_download(db, downloader)


def _guarded(what: str, fn: Callable[[], Any]) -> None:
    try:
        fn()
    except Exception:  # noqa: BLE001 - pekerjaan sampingan tak boleh mematikan worker
        log.exception("%s gagal", what)


@dataclass
class Timers:
    """Kapan pekerjaan berkala terakhir jalan (monotonic); None = belum pernah, jadi langsung jatuh tempo."""

    beat: float | None = None
    sweep: float | None = None
    purge: float | None = None


def _due(last: float | None, every: float) -> bool:
    return last is None or time.monotonic() - last > every


def step(session_factory: Callable[[], Session], providers: Any, timers: Timers, stages: Callable[[str], list[Stage]] = stages_for) -> bool:
    """Satu putaran: denyut, pengembalian job macet, satu job bila ada, penghapusan audio kedaluwarsa. True bila ada job dikerjakan."""
    if _due(timers.beat, HEARTBEAT_EVERY):

        def beat() -> None:
            with session_factory() as db:
                record_heartbeat(db, datetime.now(UTC))
                db.commit()

        _guarded("Denyut worker", beat)
        timers.beat = time.monotonic()
    if _due(timers.sweep, STALE_CHECK_EVERY):
        with session_factory() as db:
            if n := requeue_stale(db, STALE_AFTER):
                log.warning("%d job macet dikembalikan ke antrean", n)
        timers.sweep = time.monotonic()
    did_work = process_one(session_factory, stages, providers)
    if did_work or _due(timers.purge, PURGE_EVERY):

        def purge() -> None:
            if n := sweep_retention(session_factory):
                log.info("audio dihapus: %d rapat", n)

        _guarded("Penghapusan audio kedaluwarsa", purge)
        timers.purge = time.monotonic()
    return did_work


def _download_waiting(session_factory: Callable[[], Session]) -> bool:
    try:
        with session_factory() as db:
            state = asr_settings.download_state(db)
            return bool(state and state["state"] == "requested")
    except Exception:  # noqa: BLE001 - basis data yang sebentar mati ditangani putaran `step`; pemeriksaan unduhan tak boleh menjatuhkan worker
        log.debug("Pemeriksaan permintaan unduhan gagal", exc_info=True)
        return False


def main(max_loops: int | None = None) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    engine = get_engine()
    providers = LazyProviders(get_settings())
    timers = Timers()

    def factory() -> Session:
        return Session(engine)

    loops = 0
    hardware_at: float | None = None
    while max_loops is None or loops < max_loops:
        loops += 1
        if _due(hardware_at, HARDWARE_EVERY):
            _guarded("Laporan perangkat", lambda: report_hardware(factory))
            hardware_at = time.monotonic()
        threading.Thread(target=lambda: _guarded("Unduhan model", lambda: service_downloads(factory)), daemon=True).start() if _download_waiting(factory) else None
        try:
            did_work = step(factory, providers, timers)
        except Exception:  # noqa: BLE001 - basis data yang sebentar mati (restart saat pembaruan) tak boleh menghentikan worker selamanya
            log.exception("Putaran worker gagal; mencoba lagi dalam %d detik", RETRY_SECONDS)
            time.sleep(RETRY_SECONDS)
            continue
        if not did_work:
            time.sleep(IDLE_SECONDS)


if __name__ == "__main__":
    main()
