from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.db.models import User
from metups.db.session import get_session
from metups.pipeline.jobs import job_status
from metups.services.meetings import get_meeting_for

router = APIRouter(prefix="/meetings")


@router.get("/{meeting_id}/status")
def status(meeting_id: int, db: Session = Depends(get_session), user: User = Depends(current_user)) -> dict:
    get_meeting_for(db, user, meeting_id)  # 404 untuk non-peserta
    return job_status(db, meeting_id)
