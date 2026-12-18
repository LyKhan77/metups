import io
import zipfile
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import PlainTextResponse
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.config import Settings, get_settings
from metups.db.models import ActionItem, Meeting, Segment, SpeakerCluster, User
from metups.db.session import get_session
from metups.i18n import language_of
from metups.errors import Conflict, Forbidden, InvalidInput, NotFound
from metups.pipeline.jobs import enqueue
from metups.services import export as export_svc
from metups.services import meetings as svc
from metups.services import reprocess as reprocess_svc
from metups.services import summary as summary_svc

router = APIRouter(prefix="/meetings")


class MeetingCreate(BaseModel):
    title: str
    started_at: AwareDatetime
    participant_ids: list[int] = Field(default_factory=list, max_length=200)


class ParticipantOut(BaseModel):
    id: int
    name: str


class MeetingOut(BaseModel):
    id: int
    title: str
    started_at: datetime
    duration_s: float | None
    status: str
    created_by: int
    audio_deleted_at: datetime | None
    has_audio: bool
    participants: list[ParticipantOut]


class MeetingListItem(MeetingOut):
    recap: str | None
    decision_count: int
    task_count: int
    unnamed_speakers: int


class SegmentOut(BaseModel):
    id: int
    cluster_id: int | None
    start_s: float
    end_s: float
    text: str


class ClusterOut(BaseModel):
    id: int
    label: str
    user_id: int | None
    user_name: str | None
    match_score: float | None


class SummaryOut(BaseModel):
    version: int
    edited: bool
    created_at: datetime
    content: summary_svc.MeetingSummary


class ActionItemDetail(BaseModel):
    id: int
    text: str
    owner_user_id: int | None
    owner_name: str | None
    owner_label: str | None
    due_date: date | None
    done: bool
    source_segment_ids: list[int]


class MeetingDetail(BaseModel):
    meeting: MeetingOut
    segments: list[SegmentOut]
    clusters: list[ClusterOut]
    summary: SummaryOut | None = None
    action_items: list[ActionItemDetail] = Field(default_factory=list)


def meeting_out(m: Meeting) -> MeetingOut:
    return MeetingOut(
        id=m.id, title=m.title, started_at=m.started_at, duration_s=m.duration_s, status=m.status,
        created_by=m.created_by, audio_deleted_at=m.audio_deleted_at,
        has_audio=m.audio_path is not None and m.audio_deleted_at is None,
        participants=[ParticipantOut(id=p.user_id, name=p.user.name) for p in sorted(m.participants, key=lambda p: p.user.name)],
    )


@router.post("", status_code=201)
def create(body: MeetingCreate, db: Session = Depends(get_session), user: User = Depends(current_user)) -> MeetingOut:
    meeting = svc.create_meeting(db, user, body.title, body.started_at, body.participant_ids)
    db.commit()
    return meeting_out(svc.get_meeting_for(db, user, meeting.id))


MeetingStatusName = Literal["uploading", "queued", "processing", "done", "failed"]


@router.get("")
def list_(
    response: Response,
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    status: Annotated[list[MeetingStatusName] | None, Query()] = None,
    mine: bool = False,
    participant_id: Annotated[int | None, Query(ge=1)] = None,
    review: bool = False,
    sort: Literal["date", "title", "duration", "status"] = "date",
    order: Literal["asc", "desc"] = "desc",
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
) -> list[MeetingListItem]:
    """Rapat yang terlihat olehmu. Header `X-Total-Count` memuat jumlah setelah saringan, sebelum `offset`/`limit`."""
    if date_from and date_to and date_from > date_to:
        raise InvalidInput("Rentang tanggal terbalik: tanggal awal setelah tanggal akhir.")
    query = svc.MeetingQuery(date_from, date_to, q, tuple(status or ()), mine, participant_id, review, sort, order, offset, limit)
    entries, total = svc.query_meetings(db, user, query)
    response.headers["X-Total-Count"] = str(total)
    return [
        MeetingListItem(**meeting_out(e.meeting).model_dump(), recap=e.recap, decision_count=e.decision_count, task_count=e.task_count, unnamed_speakers=e.unnamed_speakers)
        for e in entries
    ]


def _items(db: Session, meeting_id: int) -> list:
    rows = db.execute(
        select(ActionItem, User.name).outerjoin(User, User.id == ActionItem.owner_user_id).where(ActionItem.meeting_id == meeting_id).order_by(ActionItem.id)
    )
    out = []
    for item, name in rows:
        item.owner_name = name  # hanya untuk keperluan serialisasi
        out.append(item)
    return out


def _summary_out(row) -> SummaryOut | None:
    if row is None:
        return None
    return SummaryOut(version=row.version, edited=row.edited_by is not None, created_at=row.created_at, content=summary_svc.MeetingSummary.model_validate(row.json))


@router.get("/{meeting_id}")
def get_one(meeting_id: int, db: Session = Depends(get_session), user: User = Depends(current_user)) -> MeetingDetail:
    meeting = svc.get_meeting_for(db, user, meeting_id)
    segments, clusters = svc.transcript_of(db, meeting)
    return MeetingDetail(
        summary=_summary_out(summary_svc.latest_summary(db, meeting.id)),
        action_items=[
            ActionItemDetail(
                id=i.id, text=i.text, owner_user_id=i.owner_user_id, owner_name=i.owner_name, owner_label=i.owner_label,
                due_date=i.due_date, done=i.done, source_segment_ids=list(i.source_segment_ids or []),
            )
            for i in _items(db, meeting.id)
        ],
        meeting=meeting_out(meeting),
        segments=[SegmentOut(id=s.id, cluster_id=s.cluster_id, start_s=s.start_s, end_s=s.end_s, text=s.text) for s in segments],
        clusters=[
            ClusterOut(id=c.id, label=c.label, user_id=c.user_id, user_name=name, match_score=c.match_score) for c, name in clusters
        ],
    )


class MeetingPatch(BaseModel):
    title: str | None = None
    participant_ids: list[int] | None = Field(default=None, max_length=200)


@router.patch("/{meeting_id}")
def patch_meeting(meeting_id: int, body: MeetingPatch, db: Session = Depends(get_session), user: User = Depends(current_user)) -> MeetingOut:
    """Ubah judul dan/atau peserta (pembuat atau admin). Peserta menentukan siapa yang boleh melihat rapat."""
    meeting = svc.update_meeting(db, user, svc.get_meeting_for(db, user, meeting_id), body.title, body.participant_ids)
    db.commit()
    return meeting_out(svc.get_meeting_for(db, user, meeting.id))


class MeetingDelete(BaseModel):
    confirm_title: str | None = None


@router.delete("/{meeting_id}", status_code=204)
def delete_(
    meeting_id: int,
    body: MeetingDelete | None = None,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Hapus permanen (pembuat atau admin): rapat, transkrip, rekap, tugas, dan berkas audio. Tidak bisa dibatalkan.
    `confirm_title` wajib sama dengan judul rapat, kecuali rapat yang masih `uploading`."""
    meeting = svc.get_meeting_for(db, user, meeting_id)
    deleted = svc.delete_meeting(db, user, meeting, body.confirm_title if body else None)
    db.commit()
    svc.remove_meeting_files(settings, deleted)
    return Response(status_code=204)


class ReprocessBody(BaseModel):
    language: Annotated[str, Field(pattern=r"^(id|en)$")] | None = None  # hanya Indonesia atau Inggris; null = deteksi otomatis di antara keduanya
    keep_speakers: bool = True


@router.post("/{meeting_id}/reprocess", status_code=202)
def reprocess(
    meeting_id: int,
    body: ReprocessBody | None = None,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Proses ulang dari audio asli (pembuat atau admin). Transkrip, rekap, dan tugas lama diganti bila prosesnya berhasil sampai
    tahap align; `keep_speakers` mempertahankan nama dan orang yang sudah dipasang pada pembicara yang cocok."""
    body = body or ReprocessBody()
    job = reprocess_svc.reprocess_meeting(db, user, svc.get_meeting_for(db, user, meeting_id), body.language, body.keep_speakers, settings)
    db.commit()
    return {"job_id": job.id, "status": "queued"}


class ClusterPatch(BaseModel):
    user_id: int | None = None
    label: Annotated[str, Field(min_length=1, max_length=80)] | None = None


@router.patch("/{meeting_id}/clusters/{cluster_id}")
def patch_cluster(
    meeting_id: int,
    cluster_id: int,
    body: ClusterPatch,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
) -> ClusterOut:
    """Koreksi manual identitas pembicara pada satu rapat. Hanya mengubah klaster ini; voice print tak pernah berubah.
    Hanya bidang yang dikirim yang diterapkan; `user_id: null` melepas identifikasi."""
    meeting = svc.get_meeting_for(db, user, meeting_id)
    cluster = db.get(SpeakerCluster, cluster_id)
    if cluster is None or cluster.meeting_id != meeting.id:
        raise NotFound("Pembicara tidak ditemukan.")
    if "user_id" in body.model_fields_set:
        if body.user_id is not None and body.user_id not in {p.user_id for p in meeting.participants}:
            raise InvalidInput("Pilih salah satu peserta rapat ini.")
        cluster.user_id, cluster.match_score = body.user_id, None  # penetapan manual: tanpa skor kecocokan
    if body.label is not None:
        cluster.label = body.label.strip()
    db.commit()
    name = db.get(User, cluster.user_id).name if cluster.user_id else None
    return ClusterOut(id=cluster.id, label=cluster.label, user_id=cluster.user_id, user_name=name, match_score=cluster.match_score)


@router.patch("/{meeting_id}/summary")
def edit_summary(meeting_id: int, body: dict, db: Session = Depends(get_session), user: User = Depends(current_user)) -> SummaryOut:
    """Menyunting rekap menghasilkan versi baru (`edited_by` terisi); versi lama tetap tersimpan."""
    meeting = svc.get_meeting_for(db, user, meeting_id)
    row = summary_svc.save_edited_summary(db, meeting, user, body)
    db.commit()
    return _summary_out(row)


@router.post("/{meeting_id}/summary/regenerate", status_code=202)
def regenerate_summary(meeting_id: int, db: Session = Depends(get_session), user: User = Depends(current_user)) -> dict:
    meeting = svc.get_meeting_for(db, user, meeting_id)
    if meeting.status not in ("done", "failed"):
        raise Conflict("Rapat ini belum selesai diproses; rekap baru bisa dibuat setelah transkrip siap.")
    if not db.scalar(select(exists().where(Segment.meeting_id == meeting.id))):
        # Gagal sebelum align: rekap kosong akan mengubah rapat menjadi "selesai" dan menghapus galat aslinya dari pandangan.
        raise Conflict("Rapat ini belum punya transkrip, jadi rekap tak bisa dibuat. Gunakan Proses ulang transkrip dari menu Aksi rapat.")
    job = enqueue(db, meeting.id, kind="summarize")  # Conflict bila sudah ada job aktif
    db.commit()
    return {"job_id": job.id, "status": "queued"}


def _render_export(db: Session, meeting: Meeting, locale: str = "id") -> tuple[str, str] | None:
    """(nama berkas, isi markdown) untuk satu rapat, atau None bila belum ada rekap. Dipakai ekspor satu rapat dan ekspor massal."""
    latest = summary_svc.latest_summary(db, meeting.id)
    if latest is None:
        return None
    segments, clusters = svc.transcript_of(db, meeting)
    text = export_svc.to_markdown(meeting, latest, segments, clusters, [p.user for p in meeting.participants], _items(db, meeting.id), locale)
    return export_svc.filename(meeting), text


@router.get("/{meeting_id}/export.md")
def export_markdown(meeting_id: int, db: Session = Depends(get_session), user: User = Depends(current_user)) -> PlainTextResponse:
    meeting = svc.get_meeting_for(db, user, meeting_id)
    rendered = _render_export(db, meeting, user.locale)
    if rendered is None:
        raise NotFound("Rekap belum tersedia untuk rapat ini.")
    name, text = rendered
    return PlainTextResponse(text, media_type="text/markdown; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})


BulkIds = Annotated[list[int], Field(min_length=1, max_length=200)]

# Isi `_dilewati.txt` mengikuti bahasa akun; namanya tetap, karena antarmuka merujuknya.
_SKIPPED_TEXT = {
    "id": {"title": "Rapat yang dilewati:", "not_found": "tidak ditemukan", "no_summary": "belum ada rekap"},
    "en": {"title": "Meetings skipped:", "not_found": "not found", "no_summary": "no summary yet"},
}


class BulkExport(BaseModel):
    ids: BulkIds


class BulkDelete(BaseModel):
    ids: BulkIds
    confirm_count: int  # jumlah rapat yang diketik pengguna; harus sama dengan jumlah id berbeda


@router.post("/bulk/export")
def bulk_export(body: BulkExport, db: Session = Depends(get_session), user: User = Depends(current_user)) -> Response:
    """Zip berisi satu `.md` per rapat yang terlihat dan sudah punya rekap. Sisanya dilewati dan dicatat di `_dilewati.txt`
    (rapat yang tak terlihat hanya muncul sebagai id "tidak ditemukan", tanpa judul)."""
    files: dict[str, str] = {}
    skipped: list[str] = []
    tx = _SKIPPED_TEXT[language_of(user.locale)]
    for meeting_id in dict.fromkeys(body.ids):
        try:
            meeting = svc.get_meeting_for(db, user, meeting_id)
        except NotFound:
            skipped.append(f"- #{meeting_id}: {tx['not_found']}")
            continue
        rendered = _render_export(db, meeting, user.locale)
        if rendered is None:
            skipped.append(f"- #{meeting_id} {meeting.title}: {tx['no_summary']}")
            continue
        name, text = rendered
        if name in files:  # judul dan tanggal sama: bedakan dengan id agar tak saling menimpa
            name = f"{name.removesuffix('.md')}-{meeting_id}.md"
        files[name] = text
    if not files:
        raise NotFound("Tak satu pun rapat yang dipilih punya rekap untuk diekspor.")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, text in files.items():
            zf.writestr(name, text)
        if skipped:
            zf.writestr("_dilewati.txt", tx["title"] + "\n" + "\n".join(skipped) + "\n")
    return Response(
        buffer.getvalue(),
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="rapat-metups.zip"',
            "X-Exported-Count": str(len(files)),
            "X-Skipped-Count": str(len(skipped)),
        },
    )


@router.post("/bulk/delete")
def bulk_delete(
    body: BulkDelete,
    db: Session = Depends(get_session),
    user: User = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Hapus permanen banyak rapat lewat jalur hapus yang sama. Konfirmasinya jumlah yang diketik; rapat yang tak terlihat, bukan
    milikmu, atau sedang diproses dilewati dan dilaporkan, sisanya tetap dihapus."""
    ids = list(dict.fromkeys(body.ids))
    if body.confirm_count != len(ids):
        raise InvalidInput("Jumlah yang diketik tidak sama dengan jumlah rapat yang dipilih; tidak ada yang dihapus.")
    deleted: list[int] = []
    skipped: list[dict] = []
    for meeting_id in ids:
        try:
            svc.delete_meeting(db, user, svc.get_meeting_for(db, user, meeting_id), None, confirmed=True)
            deleted.append(meeting_id)
        except (NotFound, Forbidden, Conflict) as e:
            skipped.append({"id": meeting_id, "reason": str(e)})
    db.commit()
    for meeting_id in deleted:
        svc.remove_meeting_files(settings, meeting_id)
    return {"deleted": deleted, "skipped": skipped}
