"""Retensi audio: audio asli dihapus setelah batas yang diatur admin. Transkrip, rekap, dan suara anggota tak tersentuh."""

import logging
import shutil
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import Meeting
from metups.services.audio import meeting_dir
from metups.services.settings import MAX_AUDIO_DAYS

log = logging.getLogger(__name__)


def purge_expired_audio(db: Session, now: datetime, retention_days: int | None) -> int:
    """Menghapus folder audio rapat yang umurnya (sejak dibuat) melewati `retention_days`; mengembalikan jumlah rapat yang diproses.

    None = simpan selamanya. 0 = segera setelah transkrip jadi (hanya rapat berstatus done; yang gagal belum tentu selesai dibaca).
    Rapat yang masih diunggah, antre, atau diproses tidak pernah disentuh. Folder yang gagal dihapus dicoba lagi pada putaran berikutnya.
    Pemanggil yang meng-commit.
    """
    if retention_days is None:
        return 0
    if not 0 <= retention_days <= MAX_AUDIO_DAYS:
        raise ValueError(f"retention_days di luar rentang: {retention_days}")
    statuses = ("done",) if retention_days == 0 else ("done", "failed")
    expired = db.scalars(
        select(Meeting).where(
            Meeting.audio_path.is_not(None),
            Meeting.audio_deleted_at.is_(None),
            Meeting.status.in_(statuses),
            Meeting.created_at < now - timedelta(days=retention_days),
        )
    ).all()
    settings = get_settings()
    purged = 0
    for meeting in expired:
        try:
            shutil.rmtree(meeting_dir(settings, meeting.id))
        except FileNotFoundError:
            pass  # sudah tak ada di disk: cukup dicatat terhapus
        except OSError:
            log.warning("Audio rapat %s gagal dihapus; dicoba lagi nanti.", meeting.id, exc_info=True)
            continue
        # Job yang gagal meninggalkan work/<id>/audio.wav (seluruh rapat, terdekode). Rapat done/failed tak punya job aktif, jadi aman dihapus.
        shutil.rmtree(settings.data_dir / "work" / str(meeting.id), ignore_errors=True)
        meeting.audio_deleted_at = now
        purged += 1
    db.flush()
    return purged
