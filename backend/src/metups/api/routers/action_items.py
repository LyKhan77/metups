from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.db.models import ActionItem, Meeting, User
from metups.db.session import get_session
from metups.errors import NotFound
from metups.services.visibility import visible_meeting_ids

router = APIRouter(prefix="/action-items")


class ActionItemRow(BaseModel):
    id: int
    meeting_id: int
    meeting_title: str
    text: str
    owner_user_id: int | None
    owner_label: str | None
    due_date: date | None
    done: bool


def _row(item: ActionItem, title: str) -> ActionItemRow:
    return ActionItemRow(
        id=item.id, meeting_id=item.meeting_id, meeting_title=title, text=item.text, owner_user_id=item.owner_user_id,
        owner_label=item.owner_label, due_date=item.due_date, done=item.done,
    )


@router.get("")
def list_items(
    owner: Annotated[Literal["me", "all"], Query()] = "me",
    status: Annotated[Literal["open", "done", "all"], Query()] = "open",
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
) -> list[ActionItemRow]:
    """Tugas dari rapat yang terlihat oleh pengguna (satu-satunya pintu akses: `visible_meeting_ids`)."""
    stmt = (
        select(ActionItem, Meeting.title)
        .join(Meeting, Meeting.id == ActionItem.meeting_id)
        .where(ActionItem.meeting_id.in_(visible_meeting_ids(user)))
    )
    if owner == "me":
        stmt = stmt.where(ActionItem.owner_user_id == user.id)
    if status != "all":
        stmt = stmt.where(ActionItem.done == (status == "done"))
    stmt = stmt.order_by(ActionItem.due_date.asc().nulls_last(), Meeting.started_at.desc(), ActionItem.id)
    return [_row(item, title) for item, title in db.execute(stmt)]


class ActionItemPatch(BaseModel):
    done: bool


@router.patch("/{item_id}")
def toggle(item_id: int, body: ActionItemPatch, db: Session = Depends(get_session), user: User = Depends(current_user)) -> ActionItemRow:
    found = db.execute(
        select(ActionItem, Meeting.title)
        .join(Meeting, Meeting.id == ActionItem.meeting_id)
        .where(ActionItem.id == item_id, ActionItem.meeting_id.in_(visible_meeting_ids(user)))
    ).first()
    if found is None:
        raise NotFound("Tugas tidak ditemukan.")
    item, title = found
    item.done = body.done
    db.commit()
    return _row(item, title)
