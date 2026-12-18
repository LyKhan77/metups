import json
import re
import shutil
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.config import Settings
from metups.db.models import Job, Meeting, Segment, SpeakerCluster, User
from metups.errors import Conflict, Gone, NotFound
from metups.pipeline.jobs import enqueue
from metups.pipeline.stages import KEEP_FILE
from metups.services.meetings import require_editor

_DEFAULT_LABEL = re.compile(r"^Pembicara \d+$")


def snapshot_speakers(db: Session, meeting: Meeting) -> list[dict]:
    """Pembicara yang punya informasi (orang terpasang atau nama kustom) beserta rentang waktu bicaranya, untuk diwariskan
    ke hasil baru. Klaster bernomor tanpa orang tak membawa apa-apa dan dilewati."""
    spans: dict[int, list[list[float]]] = defaultdict(list)
    rows = db.execute(
        select(Segment.cluster_id, Segment.start_s, Segment.end_s).where(Segment.meeting_id == meeting.id, Segment.cluster_id.is_not(None)).order_by(Segment.start_s, Segment.id)
    )
    for cluster_id, start, end in rows:
        spans[cluster_id].append([start, end])
    clusters = db.scalars(select(SpeakerCluster).where(SpeakerCluster.meeting_id == meeting.id).order_by(SpeakerCluster.id))
    return [
        {"label": c.label, "user_id": c.user_id, "spans": spans[c.id]}
        for c in clusters
        if spans[c.id] and (c.user_id is not None or not _DEFAULT_LABEL.match(c.label))
    ]


def reprocess_meeting(db: Session, user: User, meeting: Meeting, language: str | None, keep_speakers: bool, settings: Settings) -> Job:
    """Antre job proses penuh dari audio asli dengan bahasa yang dipilih (`None` = deteksi otomatis). Hasil lama tetap terlihat
    sampai tahap align menggantinya (bersama rekap dan tugas lama). Folder kerja dikosongkan agar tak ada hasil antara basi."""
    require_editor(user, meeting)
    if meeting.status not in ("done", "failed"):
        raise Conflict("Rapat ini belum selesai diproses; proses ulang bisa dilakukan setelah selesai atau gagal.")
    if meeting.audio_deleted_at is not None:
        raise Gone("Audio rapat ini sudah dihapus sesuai kebijakan retensi, jadi tidak bisa diproses ulang. Transkrip dan rekap lama tetap tersedia.")
    if not meeting.audio_path or not (settings.data_dir / meeting.audio_path).is_file():
        raise NotFound("Berkas audio tidak ditemukan di server, jadi rapat ini tidak bisa diproses ulang.")
    job = enqueue(db, meeting.id)  # Conflict bila masih ada job aktif
    keep = snapshot_speakers(db, meeting) if keep_speakers else []
    meeting.language, meeting.status = language, "queued"
    db.flush()
    workdir = settings.data_dir / "work" / str(meeting.id)
    shutil.rmtree(workdir, ignore_errors=True)
    if keep:
        workdir.mkdir(parents=True)
        (workdir / KEEP_FILE).write_text(json.dumps(keep), encoding="utf-8")
    return job
