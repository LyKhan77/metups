from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.config import Settings, get_settings
from metups.db.models import Job, User
from metups.db.session import get_session
from metups.errors import Gone, NotFound, TooLarge
from metups.services import audio as svc
from metups.services.meetings import get_meeting_for, require_editor

router = APIRouter(prefix="/meetings")

CHUNK_NUMBER = Annotated[int, Path(ge=0, le=svc.MAX_CHUNK_NUMBER)]


def _queued(job: Job) -> dict:
    return {"meeting_id": job.meeting_id, "job_id": job.id, "status": "queued"}


@router.post("/{meeting_id}/audio", status_code=202)
def upload_audio(
    meeting_id: int,
    file: UploadFile,
    request: Request,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
):
    meeting = get_meeting_for(db, user, meeting_id)
    require_editor(user, meeting)  # peserta lain hanya melihat: mereka bisa menimpa atau mengakhiri rekaman pembuat
    limit = settings.max_upload_mb * 1024 * 1024
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit + svc.COPY_BLOCK:  # + sisa untuk pembungkus multipart
        raise TooLarge("Berkas melebihi batas {max_mb} MB.", max_mb=settings.max_upload_mb)
    return _queued(svc.store_upload(db, meeting, file.file, settings))


@router.put("/{meeting_id}/chunks/{n}", status_code=204)
async def put_chunk(
    meeting_id: int,
    n: CHUNK_NUMBER,
    request: Request,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
):
    # Dibaca bertahap agar tubuh besar ditolak sebelum memenuhi memori.
    body = bytearray()
    async for part in request.stream():
        body += part
        if len(body) > svc.MAX_CHUNK_BYTES:
            raise TooLarge("Potongan terlalu besar.")

    def save():
        meeting = get_meeting_for(db, user, meeting_id)
        require_editor(user, meeting)
        svc.store_chunk(meeting, n, bytes(body), settings)

    await run_in_threadpool(save)


class RecordingState(BaseModel):
    chunks: int
    bytes: int
    next_chunk: int
    missing: list[int]
    last_received_at: datetime | None
    idle_s: float | None
    stored_seconds: float | None


@router.get("/{meeting_id}/recording")
def recording(
    meeting_id: int,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> RecordingState:
    """Potongan rekaman yang sudah diterima untuk rapat yang masih `uploading`; 409 bila rapat tak lagi menerima audio."""
    return RecordingState(**svc.recording_state(get_meeting_for(db, user, meeting_id), settings))


@router.post("/{meeting_id}/finish", status_code=202)
def finish(
    meeting_id: int,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
):
    meeting = get_meeting_for(db, user, meeting_id)
    require_editor(user, meeting)
    return _queued(svc.finish_chunks(db, meeting, settings))


@router.get("/{meeting_id}/audio")
def get_audio(
    meeting_id: int,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
):
    """Berkas audio asli untuk diputar; mendukung header Range (kembali 206) agar bisa digeser."""
    meeting = get_meeting_for(db, user, meeting_id)
    if meeting.audio_deleted_at is not None:
        raise Gone("Audio rapat ini sudah dihapus sesuai kebijakan retensi. Transkrip dan rekap tetap tersedia.")
    if not meeting.audio_path:
        raise NotFound("Audio untuk rapat ini belum tersedia.")
    root = settings.data_dir.resolve()
    path = (root / meeting.audio_path).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise NotFound("Berkas audio tidak ditemukan di server.")
    return FileResponse(path, media_type=meeting.audio_mime or "application/octet-stream")
