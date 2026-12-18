from typing import Annotated

from fastapi import APIRouter, Depends, Form, UploadFile
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.config import Settings, get_settings
from metups.db.models import User, VoiceProfile
from metups.db.session import get_session
from metups.errors import Forbidden, InvalidInput, ServiceUnavailable
from metups.providers import LazyProviders
from metups.services import voice as svc

router = APIRouter(prefix="/voice")


@router.get("")
def status(db: Session = Depends(get_session), user: User = Depends(current_user)) -> dict:
    return svc.voice_status(db.get(VoiceProfile, user.id))


@router.post("/samples", status_code=201)
def upload_samples(
    files: list[UploadFile],
    consent: Annotated[bool, Form()] = False,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Mendaftarkan suara dari 3-5 contoh sekaligus (satu kalimat per berkas). Persetujuan wajib di permintaan yang sama."""
    if not consent:
        raise Forbidden("Persetujuan diperlukan sebelum suara didaftarkan.")
    if not svc.MIN_SAMPLES <= len(files) <= svc.MAX_SAMPLES:
        raise InvalidInput("Kirim {min} sampai {max} contoh suara.", min=svc.MIN_SAMPLES, max=svc.MAX_SAMPLES)
    try:
        embedder = LazyProviders(settings).embedder
    except RuntimeError as e:
        raise ServiceUnavailable(str(e)) from e
    embeddings = [svc.embed_sample(embedder, f.file, settings) for f in files]
    profile = svc.enroll(db, user, embeddings, consent=True)
    db.commit()
    return svc.voice_status(profile)


@router.delete("", status_code=204)
def forget_voice(db: Session = Depends(get_session), user: User = Depends(current_user)) -> None:
    svc.delete_voice(db, user)
    db.commit()
