from fastapi import APIRouter, Depends
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.db.models import User, VoiceProfile
from metups.db.session import get_session

router = APIRouter()


@router.get("/users")
def directory(db: Session = Depends(get_session), _: User = Depends(current_user)):
    """Direktori ringkas untuk pemilih peserta: tanpa email atau hash."""
    has_voice = exists().where(VoiceProfile.user_id == User.id)
    rows = db.execute(select(User.id, User.name, has_voice).where(User.active).order_by(User.name, User.id))
    return [{"id": i, "name": n, "has_voice": v} for i, n, v in rows]
