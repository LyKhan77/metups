import json
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO

from sqlalchemy.orm import Session

from metups.config import Settings
from metups.db.models import Job, Meeting
from metups.errors import Conflict, InvalidAudio, TooLarge
from metups.pipeline.jobs import enqueue

MAX_CHUNK_BYTES = 32 * 1024 * 1024
MAX_CHUNK_NUMBER = 20000  # 3 jam dengan potongan 10 detik hanya ~1100; ini batas wajar, bukan batas pemakaian
COPY_BLOCK = 1024 * 1024

# Nama format ffprobe yang boleh diproses. Daftar putar (hls, concat) dan sejenisnya ditolak karena
# dapat menunjuk berkas lain di server.
ALLOWED_FORMATS = {"wav", "mp3", "mov", "mp4", "m4a", "matroska", "webm", "ogg", "flac", "aac"}
_NOT_AUDIO = "Berkas ini bukan audio yang bisa dibaca. Gunakan mp3, wav, m4a, mp4, webm, ogg, atau flac."


# Tipe MIME untuk pemutaran di browser, menurut token pertama nama format ffprobe yang dikenali.
_MIME = {
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "mov": "audio/mp4",
    "mp4": "audio/mp4",
    "m4a": "audio/mp4",
    "matroska": "audio/webm",
    "webm": "audio/webm",
    "ogg": "audio/ogg",
    "flac": "audio/flac",
    "aac": "audio/aac",
}


@dataclass(frozen=True)
class AudioInfo:
    duration_s: float
    codec: str
    mime: str


def _run(cmd: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    except FileNotFoundError as e:
        raise RuntimeError(f"{cmd[0]} tidak ditemukan di server; pasang ffmpeg.") from e
    except subprocess.TimeoutExpired as e:
        raise InvalidAudio("Berkas audio tidak bisa dibaca (waktu habis).") from e


def _decoded_duration(path: Path) -> float:
    """Durasi dengan men-decode seluruh berkas. Dipakai bila header tak memuat durasi (webm dari MediaRecorder)."""
    r = _run(
        ["ffmpeg", "-v", "error", "-protocol_whitelist", "file", "-i", str(path), "-vn", "-f", "null", "-progress", "pipe:1", "-nostats", "-"],
        timeout=600,
    )
    micros = [int(m) for m in re.findall(r"^out_time_us=(\d+)$", r.stdout, re.MULTILINE)]
    return micros[-1] / 1_000_000 if micros else 0.0


def validate_audio(path: Path, max_hours: float) -> AudioInfo:
    if not path.is_file() or path.stat().st_size == 0:
        raise InvalidAudio("Berkas kosong. Pilih file audio yang berisi rekaman.")
    probe = _run(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        timeout=30,
    )
    if probe.returncode != 0:
        raise InvalidAudio(_NOT_AUDIO)
    info = json.loads(probe.stdout or "{}")
    formats = set(str(info.get("format", {}).get("format_name", "")).split(","))
    if not formats & ALLOWED_FORMATS:
        raise InvalidAudio(_NOT_AUDIO)
    stream = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), None)
    if stream is None:
        raise InvalidAudio("Berkas ini tidak berisi trek audio.")

    try:
        duration = float(info["format"].get("duration") or stream.get("duration") or 0)
    except (TypeError, ValueError):
        duration = 0.0
    if duration <= 0:
        duration = _decoded_duration(path)
    if duration <= 0:
        raise InvalidAudio("Audio kosong: tidak ada suara yang bisa diproses.")
    if duration > max_hours * 3600:
        raise InvalidAudio("Rekaman terlalu panjang ({hours:.1f} jam). Batasnya {max_hours:g} jam per rapat.", hours=duration / 3600, max_hours=max_hours)
    mime = next(_MIME[f] for f in str(info["format"]["format_name"]).split(",") if f in _MIME)
    return AudioInfo(duration_s=duration, codec=stream.get("codec_name", "unknown"), mime=mime)


class ChunkStore:
    """Potongan rekaman satu rapat. Nomor yang sama menimpa (aman diulang); `assemble` menolak bila ada nomor hilang."""

    def __init__(self, meeting_dir: Path):
        self.meeting_dir = meeting_dir
        self.dir = meeting_dir / "chunks"

    def put(self, n: int, data: bytes) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        tmp = self.dir / f"{n:06d}.tmp"
        tmp.write_bytes(data)
        os.replace(tmp, self.dir / f"{n:06d}.part")  # atomik: potongan setengah tulis tak pernah terbaca

    def numbers(self) -> list[int]:
        return sorted(int(p.stem) for p in self.dir.glob("*.part")) if self.dir.is_dir() else []

    def total_bytes(self) -> int:
        return sum(p.stat().st_size for p in self.dir.glob("*.part")) if self.dir.is_dir() else 0

    def missing(self) -> list[int]:
        nums = self.numbers()
        return sorted(set(range(nums[-1] + 1)) - set(nums)) if nums else []

    def last_received_at(self) -> datetime | None:
        parts = list(self.dir.glob("*.part")) if self.dir.is_dir() else []
        return datetime.fromtimestamp(max(p.stat().st_mtime for p in parts), UTC) if parts else None

    def stored_seconds(self) -> float | None:
        """Lama rekaman yang sudah aman di server: potongan berurutan dari nomor 0 sampai celah pertama, digabung ke berkas
        sementara lalu dibaca ffprobe. `None` bila tak terbaca. shortcut: setelah rekaman pernah disambung (beberapa sesi WebM),
        ffprobe hanya melaporkan sesi pertama; naik ke `_decoded_duration` bila angka ini perlu tepat untuk rekaman panjang."""
        prefix = []
        for expected, n in enumerate(self.numbers()):
            if n != expected:
                break
            prefix.append(n)
        if not prefix:
            return None
        probe = self.meeting_dir / "probe.tmp"
        try:
            with probe.open("wb") as dst:
                for n in prefix:
                    with (self.dir / f"{n:06d}.part").open("rb") as src:
                        shutil.copyfileobj(src, dst, COPY_BLOCK)
            r = _run(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration", "-of", "csv=p=0", str(probe)], timeout=30)
        except InvalidAudio:
            return None
        finally:
            probe.unlink(missing_ok=True)
        try:
            seconds = float(r.stdout.strip()) if r.returncode == 0 else 0.0
        except ValueError:
            return None
        return seconds if seconds > 0 else None

    def assemble(self) -> Path:
        nums = self.numbers()
        if not nums:
            raise Conflict("Belum ada potongan rekaman yang diterima.")
        missing = sorted(set(range(nums[-1] + 1)) - set(nums))
        if missing:
            raise Conflict("Potongan hilang: {missing}. Kirim ulang potongan itu lalu selesaikan lagi.", missing=", ".join(map(str, missing)))
        out = self.meeting_dir / "original.rec"
        with out.open("wb") as dst:
            for n in nums:
                with (self.dir / f"{n:06d}.part").open("rb") as src:
                    shutil.copyfileobj(src, dst, COPY_BLOCK)
        return out

    def clear(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)


def meeting_dir(settings: Settings, meeting_id: int) -> Path:
    return settings.data_dir / "audio" / str(meeting_id)


def ensure_accepts_audio(meeting: Meeting) -> None:
    if meeting.status != "uploading":
        raise Conflict("Rapat ini sudah memiliki audio yang diproses atau sedang menunggu giliran.")


def _accept(db: Session, meeting: Meeting, path: Path, settings: Settings) -> Job:
    info = validate_audio(path, settings.max_meeting_hours)
    job = enqueue(db, meeting.id)
    meeting.audio_path = path.relative_to(settings.data_dir).as_posix()
    meeting.duration_s = info.duration_s
    meeting.audio_mime = info.mime
    meeting.status = "queued"
    db.commit()
    return job


def store_upload(db: Session, meeting: Meeting, stream: BinaryIO, settings: Settings) -> Job:
    ensure_accepts_audio(meeting)
    limit = settings.max_upload_mb * 1024 * 1024
    target_dir = meeting_dir(settings, meeting.id)
    target_dir.mkdir(parents=True, exist_ok=True)
    # Nama dan ekstensi dari klien tidak dipakai: ekstensi memengaruhi deteksi format ffmpeg (mis. .m3u8 jadi daftar putar).
    target = target_dir / "original.bin"
    try:
        size = 0
        with target.open("wb") as dst:
            while block := stream.read(COPY_BLOCK):
                size += len(block)
                if size > limit:
                    raise TooLarge("Berkas melebihi batas {max_mb} MB.", max_mb=settings.max_upload_mb)
                dst.write(block)
        return _accept(db, meeting, target, settings)
    except BaseException:
        target.unlink(missing_ok=True)
        raise


def store_chunk(meeting: Meeting, n: int, data: bytes, settings: Settings) -> None:
    ensure_accepts_audio(meeting)
    if not data:
        raise InvalidAudio("Potongan kosong tidak diterima.")
    store = ChunkStore(meeting_dir(settings, meeting.id))
    if store.total_bytes() + len(data) > settings.max_upload_mb * 1024 * 1024:
        raise TooLarge("Total rekaman melebihi batas {max_mb} MB.", max_mb=settings.max_upload_mb)
    store.put(n, data)


def recording_state(meeting: Meeting, settings: Settings) -> dict:
    """Apa yang sudah diterima server untuk rekaman yang belum diselesaikan; dasar pemulihan setelah koneksi atau tab terputus.
    `next_chunk` adalah nomor untuk potongan pertama bila klien melanjutkan merekam (sesi baru, penomoran berlanjut)."""
    ensure_accepts_audio(meeting)
    store = ChunkStore(meeting_dir(settings, meeting.id))
    nums = store.numbers()
    last = store.last_received_at()
    return {
        "chunks": len(nums),
        "bytes": store.total_bytes(),
        "next_chunk": nums[-1] + 1 if nums else 0,
        "missing": store.missing(),
        "last_received_at": last,
        "idle_s": round((datetime.now(UTC) - last).total_seconds(), 1) if last else None,  # jam server: dasar penjaga "rekaman masih berjalan"
        "stored_seconds": store.stored_seconds(),
    }


def finish_chunks(db: Session, meeting: Meeting, settings: Settings) -> Job:
    ensure_accepts_audio(meeting)
    store = ChunkStore(meeting_dir(settings, meeting.id))
    assembled = store.assemble()
    try:
        job = _accept(db, meeting, assembled, settings)
    except BaseException:
        assembled.unlink(missing_ok=True)  # potongan tetap ada agar klien bisa memperbaiki dan mencoba lagi
        raise
    store.clear()
    return job
