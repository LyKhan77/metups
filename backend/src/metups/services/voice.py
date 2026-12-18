from datetime import UTC, datetime
from typing import BinaryIO

from sqlalchemy import delete
from sqlalchemy.orm import Session

from metups.config import Settings
from metups.db.models import User, VoiceProfile
from metups.errors import Forbidden, InvalidInput, TooLarge
from metups.media import ffmpeg_to_wav
from metups.providers.base import SpeakerEmbedder
from metups.services.audio import COPY_BLOCK, validate_audio
from metups.voicematch import _unit, best_match, match_cluster, mean_unit

__all__ = ["best_match", "match_cluster", "mean_unit", "enroll", "delete_voice", "embed_sample", "voice_status"]

SAMPLE_MAX_S = 60
SAMPLE_MAX_BYTES = 20 * 1024 * 1024
MIN_SAMPLES, MAX_SAMPLES = 3, 5


def enroll(db: Session, user: User, embeddings: list[list[float]], consent: bool) -> VoiceProfile:
    """Mendaftarkan atau mengganti voice print: satu vektor rata-rata ternormalisasi. Tanpa persetujuan: Forbidden."""
    if not consent:
        raise Forbidden("Persetujuan diperlukan sebelum suara didaftarkan.")
    if not embeddings:
        raise InvalidInput("Belum ada contoh suara.")
    if len({len(e) for e in embeddings}) != 1:
        raise InvalidInput("Contoh suara tidak konsisten. Rekam ulang ketiganya.")
    mean = mean_unit(embeddings)
    if mean is None or any(_unit(e) is None for e in embeddings):
        raise InvalidInput("Contoh suara tidak bisa dipakai (tanpa suara). Rekam ulang di tempat yang lebih tenang.")
    profile = db.get(VoiceProfile, user.id) or VoiceProfile(user_id=user.id)
    profile.embedding = mean
    profile.sample_count = len(embeddings)
    profile.consent_at = datetime.now(UTC)
    db.add(profile)
    db.flush()
    return profile


def delete_voice(db: Session, user: User) -> None:
    """Menghapus voice print secara fisik (baris dibuang, bukan ditandai)."""
    db.execute(delete(VoiceProfile).where(VoiceProfile.user_id == user.id))
    db.flush()


def embed_sample(embedder: SpeakerEmbedder, stream: BinaryIO, settings: Settings) -> list[float]:
    """Satu contoh suara dari unggahan: simpan sementara, validasi, ubah ke WAV, lalu embed seluruhnya."""
    work = settings.data_dir / "tmp" / f"voice-{id(stream)}"
    work.mkdir(parents=True, exist_ok=True)
    try:
        raw = work / "sample.bin"
        size = 0
        with raw.open("wb") as dst:
            while block := stream.read(COPY_BLOCK):
                size += len(block)
                if size > SAMPLE_MAX_BYTES:
                    raise TooLarge("Contoh suara terlalu besar. Rekam satu kalimat saja.")
                dst.write(block)
        info = validate_audio(raw, SAMPLE_MAX_S / 3600)
        wav = work / "sample.wav"
        ffmpeg_to_wav(raw, wav, timeout=120)
        return embedder.embed(wav, 0.0, info.duration_s)
    finally:
        import shutil

        shutil.rmtree(work, ignore_errors=True)


def voice_status(profile: VoiceProfile | None) -> dict:
    if profile is None:
        return {"enrolled": False, "consent_at": None, "sample_count": 0}
    return {"enrolled": True, "consent_at": profile.consent_at.isoformat(), "sample_count": profile.sample_count}
