"""Kesehatan sistem untuk admin: basis data, denyut worker, LLM (hanya sudah diatur atau belum), dan disk."""

import os
import shutil
from datetime import datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import AppSetting
from metups.services.settings import get_llm_settings

HEARTBEAT_KEY = "worker_heartbeat"
GB = 1_000_000_000


def record_heartbeat(db: Session, now: datetime) -> None:
    row = db.get(AppSetting, HEARTBEAT_KEY)
    if row is None:
        db.add(AppSetting(key=HEARTBEAT_KEY, value={"at": now.isoformat()}))
    else:
        row.value = {"at": now.isoformat()}
    db.flush()


def worker_last_seen(db: Session) -> datetime | None:
    row = db.get(AppSetting, HEARTBEAT_KEY)
    return datetime.fromisoformat(row.value["at"]) if row else None


def _audio_used_bytes(root: Path) -> int:
    return sum((Path(d) / f).stat().st_size for d, _, files in os.walk(root / "audio") for f in files)


def _disk(root: Path) -> shutil._ntuple_diskusage:
    probe = root
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent  # folder data belum dibuat: ukur disk tempat ia akan berada
    return shutil.disk_usage(probe)


def health_report(db: Session) -> dict:
    settings = get_settings()
    try:
        db.execute(select(1))
        db_status = "ok"
    except Exception:  # noqa: BLE001 - laporan kesehatan tak boleh ikut gagal
        db_status = "error"
    seen = worker_last_seen(db) if db_status == "ok" else None
    llm = get_llm_settings(db)
    configured = bool(llm.base_url and llm.model)
    disk = _disk(settings.data_dir)
    return {
        "db": db_status,
        "worker_last_seen": seen.isoformat() if seen else None,
        "llm": {"configured": configured, "is_local": llm.is_local if configured else None},  # tanpa alamat dan kunci
        "disk_free_gb": round(disk.free / GB, 1),
        "disk_total_gb": round(disk.total / GB, 1),
        "audio_used_bytes": _audio_used_bytes(settings.data_dir),
    }
