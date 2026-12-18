import logging
import shutil
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from metups.config import Settings, get_settings
from metups.db.models import ActionItem, Job, Meeting, MeetingParticipant, Segment, SpeakerCluster, Summary, User, VoiceProfile
from metups.errors import Conflict, Forbidden, InvalidInput, NotFound
from metups.services.visibility import visible_meeting_ids

log = logging.getLogger(__name__)

TITLE_MAX = 200
NOT_FOUND = "Rapat tidak ditemukan."  # sama untuk rapat yang tak ada dan yang tak terlihat: tidak membocorkan keberadaan


def _clean_title(title: str) -> str:
    title = title.strip()
    if not title or len(title) > TITLE_MAX:
        raise InvalidInput("Judul rapat wajib diisi dan maksimal {max} karakter.", max=TITLE_MAX)
    return title


def create_meeting(db: Session, user: User, title: str, started_at: datetime, participant_ids: list[int]) -> Meeting:
    title = _clean_title(title)
    wanted = set(participant_ids) | {user.id}
    active = set(db.scalars(select(User.id).where(User.id.in_(wanted), User.active)))
    if active != wanted:
        raise InvalidInput("Ada peserta yang tidak ditemukan atau sudah nonaktif.")
    meeting = Meeting(title=title, started_at=started_at, created_by=user.id)
    meeting.participants = [MeetingParticipant(user_id=uid) for uid in sorted(wanted)]
    db.add(meeting)
    db.flush()
    return meeting


def require_editor(user: User, meeting: Meeting) -> None:
    """Mengubah, memproses ulang, dan menghapus rapat hanya untuk pembuatnya atau admin; peserta lain hanya melihat."""
    if user.role != "admin" and meeting.created_by != user.id:
        raise Forbidden("Hanya pembuat rapat atau admin yang boleh mengubah, memproses ulang, atau menghapus rapat ini.")


def update_meeting(db: Session, user: User, meeting: Meeting, title: str | None = None, participant_ids: list[int] | None = None) -> Meeting:
    """Judul dan/atau peserta. Pembuat selalu tetap peserta (kalau tidak, ia kehilangan akses). Peserta yang dilepas juga kehilangan
    penetapan pembicara di klaster rapat ini (labelnya tetap); hanya peserta baru yang harus aktif."""
    require_editor(user, meeting)
    if title is None and participant_ids is None:
        raise InvalidInput("Tidak ada yang diubah: kirim judul atau daftar peserta.")
    if title is not None:
        meeting.title = _clean_title(title)
    if participant_ids is not None:
        wanted = set(participant_ids) | {meeting.created_by}
        current = {p.user_id for p in meeting.participants}
        added = wanted - current
        if set(db.scalars(select(User.id).where(User.id.in_(added), User.active))) != added:
            raise InvalidInput("Ada peserta yang tidak ditemukan atau sudah nonaktif.")
        removed = current - wanted
        for p in [p for p in meeting.participants if p.user_id in removed]:
            meeting.participants.remove(p)
        meeting.participants.extend(MeetingParticipant(user_id=uid) for uid in sorted(added))
        if removed:
            db.execute(
                update(SpeakerCluster).where(SpeakerCluster.meeting_id == meeting.id, SpeakerCluster.user_id.in_(removed)).values(user_id=None, match_score=None)
            )
    db.flush()
    return meeting


def delete_meeting(db: Session, user: User, meeting: Meeting, confirm_title: str | None, *, confirmed: bool = False) -> int:
    """Menghapus baris rapat; segmen, klaster, rekap, tugas, peserta, dan job ikut terhapus oleh `ON DELETE CASCADE`.
    Rapat yang masih `uploading` (rekaman terputus, belum ada isi) boleh dibuang tanpa mengetik judul; yang lain wajib,
    kecuali pemanggil sudah mengonfirmasi dengan cara lain (`confirmed`, mis. jumlah yang diketik pada hapus massal).
    Memanggil `remove_meeting_files` setelah commit: berkas baru hilang bila basis data benar-benar sudah berubah."""
    require_editor(user, meeting)
    if db.scalar(select(exists().where(Job.meeting_id == meeting.id, Job.state.in_(("queued", "running"))))):
        raise Conflict("Rapat ini sedang diproses atau menunggu giliran; tunggu sampai selesai sebelum menghapusnya.")
    if not confirmed and meeting.status != "uploading" and (confirm_title or "").strip() != meeting.title:
        raise InvalidInput("Ketik judul rapat persis seperti aslinya untuk mengonfirmasi penghapusan.")
    meeting_id = meeting.id
    db.delete(meeting)
    db.flush()
    return meeting_id


def remove_meeting_files(settings: Settings, meeting_id: int) -> None:
    """Audio, potongan rekaman, dan folder kerja. Gagal menghapus berkas tak membatalkan penghapusan rapat (sisa dicatat di log)."""
    for sub in ("audio", "work"):
        path = settings.data_dir / sub / str(meeting_id)
        shutil.rmtree(path, ignore_errors=True)
        if path.exists():
            log.warning("Berkas rapat %s tak sepenuhnya terhapus: %s", meeting_id, path)


def _with_people():
    return selectinload(Meeting.participants).selectinload(MeetingParticipant.user)


def get_meeting_for(db: Session, user: User, meeting_id: int) -> Meeting:
    meeting = db.scalar(
        select(Meeting).where(Meeting.id == meeting_id, Meeting.id.in_(visible_meeting_ids(user))).options(_with_people())
    )
    if meeting is None:
        raise NotFound(NOT_FOUND)
    return meeting


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _date_clauses(date_from: date | None, date_to: date | None) -> list:
    tz = ZoneInfo(get_settings().tz)
    clauses = []
    if date_from:
        clauses.append(Meeting.started_at >= datetime.combine(date_from, time.min, tzinfo=tz))
    if date_to:
        clauses.append(Meeting.started_at < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz))
    return clauses


def list_meetings(
    db: Session,
    user: User,
    date_from: date | None,
    date_to: date | None,
    q: str | None,
    limit: int = 100,
) -> list[Meeting]:
    """Rapat yang terlihat oleh `user`, terbaru dulu. Tanggal dibaca di zona waktu aplikasi; `date_to` inklusif."""
    stmt = select(Meeting).where(Meeting.id.in_(visible_meeting_ids(user)), *_date_clauses(date_from, date_to)).options(_with_people())
    if q and q.strip():
        stmt = stmt.where(Meeting.title.ilike(f"%{_escape_like(q.strip())}%", escape="\\"))
    return list(db.scalars(stmt.order_by(Meeting.started_at.desc(), Meeting.id.desc()).limit(limit)))


def transcript_of(db: Session, meeting: Meeting) -> tuple[list[Segment], list[tuple[SpeakerCluster, str | None]]]:
    """Transkrip rapat yang sudah lolos pemeriksaan akses (`meeting` berasal dari `get_meeting_for`).
    Segmen berurutan waktu; klaster disertai nama orang bila sudah teridentifikasi."""
    segments = list(db.scalars(select(Segment).where(Segment.meeting_id == meeting.id).order_by(Segment.start_s, Segment.id)))
    clusters = [
        (cluster, name)
        for cluster, name in db.execute(
            select(SpeakerCluster, User.name)
            .outerjoin(User, User.id == SpeakerCluster.user_id)
            .where(SpeakerCluster.meeting_id == meeting.id)
            .order_by(SpeakerCluster.id)
        )
    ]
    return segments, clusters


RECAP_MAX = 200
_SORTS = {
    "date": lambda: Meeting.started_at,
    "title": lambda: func.lower(Meeting.title),
    "duration": lambda: Meeting.duration_s,
    "status": lambda: Meeting.status,
}


@dataclass(frozen=True)
class MeetingQuery:
    date_from: date | None = None
    date_to: date | None = None
    q: str | None = None
    statuses: tuple[str, ...] = ()
    mine: bool = False
    participant_id: int | None = None
    review: bool = False
    sort: str = "date"
    order: str = "desc"
    offset: int = 0
    limit: int = 100


@dataclass(frozen=True)
class MeetingEntry:
    meeting: Meeting
    recap: str | None
    decision_count: int
    task_count: int
    unnamed_speakers: int


def _snippet(text: object, limit: int = RECAP_MAX) -> str | None:
    """Awal ringkasan, maksimal `limit` karakter, dipotong di batas kata dan diakhiri elipsis."""
    if not isinstance(text, str):
        return None
    flat = " ".join(text.split())
    if len(flat) <= limit:
        return flat or None
    head = flat[:limit]
    if flat[limit] != " " and " " in head:
        head = head.rsplit(" ", 1)[0]
    return head.rstrip(" ,;:.-") + "…"


def _has_participant(user_id: int):
    return select(MeetingParticipant.meeting_id).where(MeetingParticipant.meeting_id == Meeting.id, MeetingParticipant.user_id == user_id).exists()


def query_meetings(db: Session, user: User, f: MeetingQuery) -> tuple[list[MeetingEntry], int]:
    """Rapat yang terlihat oleh `user` menurut saringan, urutan dan halaman `f`, beserta jumlah total sebelum halaman.
    Cuplikan dan hitungan diambil dengan jumlah kueri tetap (tanpa N+1)."""
    where = [Meeting.id.in_(visible_meeting_ids(user)), *_date_clauses(f.date_from, f.date_to)]
    # Ruling: "belum dikenali" hanya berarti bila sistem punya suara terdaftar untuk dicocokkan; tanpa itu semua klaster anonim dan tanda itu derau.
    can_recognise = bool(db.scalar(select(exists().where(VoiceProfile.user_id.is_not(None)))))
    if f.statuses:
        where.append(Meeting.status.in_(f.statuses))
    if f.mine:
        where.append(or_(Meeting.created_by == user.id, _has_participant(user.id)))
    if f.participant_id is not None:
        where.append(_has_participant(f.participant_id))
    if f.review:
        unnamed = select(SpeakerCluster.id).where(SpeakerCluster.meeting_id == Meeting.id, SpeakerCluster.user_id.is_(None)).exists()
        where.append(or_(Meeting.status == "failed", unnamed) if can_recognise else Meeting.status == "failed")
    if f.q and f.q.strip():
        like = f"%{_escape_like(f.q.strip())}%"
        by_person = (
            select(MeetingParticipant.meeting_id)
            .join(User, User.id == MeetingParticipant.user_id)
            .where(MeetingParticipant.meeting_id == Meeting.id, User.name.ilike(like, escape="\\"))
            .exists()
        )
        # shortcut: ILIKE pada teks transkrip, tanpa indeks; naik ke pg_trgm atau FTS bila basis data besar dan pencarian melambat.
        by_text = select(Segment.id).where(Segment.meeting_id == Meeting.id, Segment.text.ilike(like, escape="\\")).exists()
        where.append(or_(Meeting.title.ilike(like, escape="\\"), by_person, by_text))

    total = db.scalar(select(func.count()).select_from(Meeting).where(*where)) or 0
    column = _SORTS[f.sort]()
    primary = column.desc() if f.order == "desc" else column.asc()
    if f.sort == "duration":
        primary = primary.nulls_last()
    tie = Meeting.id.desc() if f.order == "desc" else Meeting.id.asc()
    meetings = list(db.scalars(select(Meeting).where(*where).options(_with_people()).order_by(primary, tie).limit(f.limit).offset(f.offset)))
    if not meetings:
        return [], total

    ids = [m.id for m in meetings]
    latest: dict[int, dict] = {}
    for row in db.scalars(select(Summary).where(Summary.meeting_id.in_(ids)).order_by(Summary.meeting_id, Summary.version.desc())):
        latest.setdefault(row.meeting_id, row.json)
    tasks = {mid: n for mid, n in db.execute(select(ActionItem.meeting_id, func.count()).where(ActionItem.meeting_id.in_(ids)).group_by(ActionItem.meeting_id))}
    nameless = {
        mid: n
        for mid, n in db.execute(
            select(SpeakerCluster.meeting_id, func.count()).where(SpeakerCluster.meeting_id.in_(ids), SpeakerCluster.user_id.is_(None)).group_by(SpeakerCluster.meeting_id)
        )
        if can_recognise
    }
    return [
        MeetingEntry(
            meeting=m,
            recap=_snippet(latest.get(m.id, {}).get("ringkasan")),
            decision_count=len(latest.get(m.id, {}).get("keputusan") or []),
            task_count=tasks.get(m.id, 0),
            unnamed_speakers=nameless.get(m.id, 0),
        )
        for m in meetings
    ], total
