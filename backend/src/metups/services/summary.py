import json
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import ActionItem, Meeting, MeetingParticipant, Segment, SpeakerCluster, Summary, User
from metups.errors import InvalidInput, LLMError
from metups.i18n import DAY_NAMES, day_name, language_of, localize_speaker
from metups.providers.base import LLMClient

log = logging.getLogger("metups.summary")

SINGLE_CALL_TOKENS = 60_000  # sampai sini satu panggilan; lebih panjang: map-reduce
CHUNK_TOKENS = 40_000
CHARS_PER_TOKEN = 3  # perkiraan konservatif untuk bahasa Indonesia
MAX_RETRIES = 2  # JSON tak valid diulang maksimum dua kali (jadi tiga panggilan)

DAYS = DAY_NAMES["id"]


class SummaryInvalid(LLMError):
    """LLM tak menghasilkan rekap yang bisa dipakai setelah semua percobaan."""


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Topic(_Model):
    judul: str
    mulai_s: float
    akhir_s: float


class Point(_Model):
    teks: str
    segment_ids: list[int] = []


class ActionItemOut(_Model):
    teks: str
    pic: str | None = None
    tenggat: str | None = None
    segment_ids: list[int] = []


class MeetingSummary(_Model):
    ringkasan: str = ""
    topik: list[Topic] = []
    keputusan: list[Point] = []
    action_items: list[ActionItemOut] = []
    pertanyaan_terbuka: list[Point] = []
    dibuang: int = 0  # jumlah poin tanpa sumber valid yang dibuang (informasi)


@dataclass(frozen=True)
class SegmentView:
    id: int
    start_s: float
    end_s: float
    speaker: str
    text: str


def clock(seconds: float) -> str:
    total = max(0, int(seconds))
    h, rest = divmod(total, 3600)
    return f"{h}:{rest // 60:02d}:{rest % 60:02d}" if h else f"{rest // 60:02d}:{rest % 60:02d}"


def local_date(started_at: datetime, locale: str = "id") -> str:
    """"Senin, 14-12-2026" (Indonesia) atau "Monday, 2026-12-14" (English: tanggal ISO supaya tak rancu hari-bulan)."""
    local = started_at.astimezone(ZoneInfo(get_settings().tz))
    return f"{day_name(local.weekday(), locale)}, {local:%Y-%m-%d}" if locale == "en" else f"{DAYS[local.weekday()]}, {local:%d-%m-%Y}"


# --- validasi -----------------------------------------------------------------------------------------

def validate_summary(raw: object, valid_ids: set[int], *, require_sources: bool = True, reject_unknown: bool = False) -> MeetingSummary:
    """Mengubah keluaran LLM (atau suntingan manusia) menjadi rekap bertipe.
    Mode LLM (`require_sources`): poin tanpa id sumber yang sah dibuang dan dihitung di `dibuang`.
    Mode suntingan (`reject_unknown`): id yang tak ada di rapat ditolak; poin tanpa sumber boleh (catatan sendiri)."""
    if not isinstance(raw, dict):
        raise SummaryInvalid("Keluaran bukan objek JSON.")
    try:
        parsed = MeetingSummary.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        raise SummaryInvalid(f"Struktur rekap tidak sesuai skema di '{'.'.join(map(str, first['loc']))}': {first['msg']}") from e

    dropped = 0

    def keep(items):
        nonlocal dropped
        kept = []
        for it in items:
            unknown = [i for i in it.segment_ids if i not in valid_ids]
            if reject_unknown and unknown:
                raise InvalidInput("Sumber tidak valid: segmen {segment} tidak ada di rapat ini.", segment=unknown[0])
            it.segment_ids = [i for i in it.segment_ids if i in valid_ids]
            if require_sources and not it.segment_ids:
                dropped += 1
                continue
            kept.append(it)
        return kept

    parsed.keputusan = keep(parsed.keputusan)
    parsed.action_items = keep(parsed.action_items)
    parsed.pertanyaan_terbuka = keep(parsed.pertanyaan_terbuka)
    parsed.topik = [t for t in parsed.topik if 0 <= t.mulai_s <= t.akhir_s]
    parsed.dibuang = dropped
    if dropped:
        log.warning("rekap: %d poin tanpa sumber valid dibuang", dropped)
    return parsed


def match_owner(name: str | None, members: list[User]) -> int | None:
    """Mencocokkan nama PIC dengan anggota: nama lengkap, lalu nama depan; None bila tak ada atau ambigu."""
    norm = lambda s: " ".join(re.sub(r"[^\w\s]", " ", s.casefold()).split())  # noqa: E731
    wanted = norm(name or "")
    if not wanted:
        return None
    full = [m.id for m in members if norm(m.name) == wanted]
    if len(full) == 1:
        return full[0]
    if full:
        return None
    first = wanted.split()[0]
    by_first = [m.id for m in members if norm(m.name).split()[:1] == [first]]
    return by_first[0] if len(by_first) == 1 else None


# --- prompt ---------------------------------------------------------------------------------------------

SYSTEM = (
    "Kamu asisten yang merangkum rapat tim dalam bahasa Indonesia. Balas HANYA dengan satu objek JSON "
    "(tanpa teks lain, tanpa markdown) berisi kunci: ringkasan (string, 3-6 kalimat), "
    "topik (daftar {judul, mulai_s, akhir_s}), keputusan (daftar {teks, segment_ids}), "
    "action_items (daftar {teks, pic, tenggat, segment_ids}), pertanyaan_terbuka (daftar {teks, segment_ids}).\n"
    "Aturan:\n"
    "1. Setiap keputusan, action item, dan pertanyaan terbuka WAJIB memuat segment_ids berisi id segmen sumbernya "
    "(angka setelah huruf S pada baris transkrip). Jangan mengarang id.\n"
    "2. Hanya tulis hal yang benar-benar diucapkan; jangan menambah atau menebak.\n"
    "3. pic = nama orang yang bertanggung jawab seperti disebut dalam rapat, atau null bila tidak jelas.\n"
    "4. tenggat = tanggal berformat YYYY-MM-DD (hitung dari tanggal rapat bila disebut relatif, mis. 'Jumat'), atau null.\n"
    "5. Bagian yang tak ada isinya diberi daftar kosong.\n"
    "6. Istilah Inggris yang dipakai pembicara dibiarkan apa adanya."
)


SYSTEM_EN = (
    "You summarise team meetings, writing in English. Reply ONLY with one JSON object "
    "(no other text, no markdown) with these keys: ringkasan (string, 3-6 sentences), "
    "topik (list of {judul, mulai_s, akhir_s}), keputusan (list of {teks, segment_ids}), "
    "action_items (list of {teks, pic, tenggat, segment_ids}), pertanyaan_terbuka (list of {teks, segment_ids}). "
    "The key names stay exactly as written; only the text values are in English.\n"
    "Rules:\n"
    "1. Every decision, action item and open question MUST carry segment_ids listing the ids of its source segments "
    "(the number after the letter S on a transcript line). Never invent ids.\n"
    "2. Write only what was actually said; do not add or guess.\n"
    "3. pic = the name of the person responsible as mentioned in the meeting, or null if unclear.\n"
    "4. tenggat = a date formatted YYYY-MM-DD (work it out from the meeting date when stated relatively, e.g. 'Friday'), or null.\n"
    "5. Sections with no content get an empty list.\n"
    "6. Terms in another language that the speakers used are left as they are."
)
_PROMPTS = {
    "id": {"system": SYSTEM, "part": "\nIni bagian {i} dari {n} transkrip rapat; rangkum hanya bagian ini.", "meeting": "Rapat", "date": "Tanggal rapat", "people": "Peserta", "transcript": "Transkrip"},
    "en": {"system": SYSTEM_EN, "part": "\nThis is part {i} of {n} of the meeting transcript; summarise only this part.", "meeting": "Meeting", "date": "Meeting date", "people": "Participants", "transcript": "Transcript"},
}


def build_prompt(
    segments: list[SegmentView], participants: list[str], started_at: datetime, *, title: str = "", part: tuple[int, int] | None = None, language: str = "id"
) -> list[dict]:
    p = _PROMPTS[language_of(language)]
    system = p["system"]
    if part:
        system += p["part"].format(i=part[0], n=part[1])
    lines = [f"[S{s.id} {clock(s.start_s)} {s.speaker}] {s.text}" for s in segments]
    header = [f"{p['meeting']}: {title}" if title else None, f"{p['date']}: {local_date(started_at, language_of(language))}", f"{p['people']}: {', '.join(participants)}"]
    user = "\n".join(h for h in header if h) + f"\n\n{p['transcript']}:\n" + "\n".join(lines)
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


# --- pemanggilan LLM ------------------------------------------------------------------------------------

def _parse_json(text: str) -> object:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except ValueError:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 < end:
            return json.loads(text[start : end + 1])
        raise


def _ask(llm: LLMClient, messages: list[dict], valid_ids: set[int], language: str = "id") -> MeetingSummary:
    msgs = list(messages)
    last = ""
    for _ in range(MAX_RETRIES + 1):
        reply = llm.chat(msgs, json_mode=True).content
        try:
            return validate_summary(_parse_json(reply), valid_ids)
        except (ValueError, SummaryInvalid) as e:
            last = str(e)
            msgs = msgs + [
                {"role": "assistant", "content": reply},
                {"role": "user", "content": f"Invalid output: {last}. Reply again with only one valid JSON object matching the schema." if language == "en" else f"Keluaran tidak valid: {last}. Balas ulang hanya dengan satu objek JSON yang valid sesuai skema."},
            ]
    raise SummaryInvalid(f"LLM tidak menghasilkan JSON rekap yang valid setelah {MAX_RETRIES + 1} percobaan: {last}")


def _chunks(views: list[SegmentView]) -> list[list[SegmentView]]:
    budget = CHUNK_TOKENS * CHARS_PER_TOKEN
    out, current, used = [], [], 0
    for v in views:
        size = len(v.text) + 24
        if current and used + size > budget:
            out.append(current)
            current, used = [], 0
        current.append(v)
        used += size
    return out + [current] if current else out


def _dedupe(items, key):
    seen, out = set(), []
    for it in items:
        k = key(it).strip().casefold()
        if k not in seen:
            seen.add(k)
            out.append(it)
    return out


def _merge(llm: LLMClient, parts: list[MeetingSummary], language: str = "id") -> MeetingSummary:
    merged = MeetingSummary(
        topik=sorted(_dedupe([t for p in parts for t in p.topik], lambda t: t.judul), key=lambda t: t.mulai_s),
        keputusan=_dedupe([k for p in parts for k in p.keputusan], lambda k: k.teks),
        action_items=_dedupe([a for p in parts for a in p.action_items], lambda a: a.teks),
        pertanyaan_terbuka=_dedupe([q for p in parts for q in p.pertanyaan_terbuka], lambda q: q.teks),
        dibuang=sum(p.dibuang for p in parts),
    )
    en = language == "en"
    numbered = "\n".join(f"{'Part' if en else 'Bagian'} {i + 1}: {p.ringkasan}" for i, p in enumerate(parts))
    fallback = " ".join(p.ringkasan for p in parts if p.ringkasan)
    reply = llm.chat(
        [
            {"role": "system", "content": 'Merge the following meeting-part summaries into one complete summary (3-6 sentences) in English. Reply JSON: {"ringkasan": "..."}' if en else 'Gabungkan ringkasan bagian-bagian rapat berikut menjadi satu ringkasan utuh (3-6 kalimat) dalam bahasa Indonesia. Balas JSON: {"ringkasan": "..."}'},
            {"role": "user", "content": numbered},
        ],
        json_mode=True,
    ).content
    try:
        text = _parse_json(reply)["ringkasan"]  # type: ignore[index]
        merged.ringkasan = text.strip() if isinstance(text, str) and text.strip() else fallback
    except (ValueError, KeyError, TypeError):
        merged.ringkasan = fallback  # penggabungan ringkasan gagal: gabungan teks bagian tetap berguna
    return merged


# --- layanan ---------------------------------------------------------------------------------------------

def latest_summary(db: Session, meeting_id: int) -> Summary | None:
    return db.scalar(select(Summary).where(Summary.meeting_id == meeting_id).order_by(Summary.version.desc()).limit(1))


def _views(db: Session, meeting_id: int, language: str = "id") -> list[SegmentView]:
    names = {
        c.id: (name or localize_speaker(c.label, language))
        for c, name in db.execute(
            select(SpeakerCluster, User.name).outerjoin(User, User.id == SpeakerCluster.user_id).where(SpeakerCluster.meeting_id == meeting_id)
        )
    }
    segs = db.scalars(select(Segment).where(Segment.meeting_id == meeting_id).order_by(Segment.start_s, Segment.id))
    return [SegmentView(s.id, s.start_s, s.end_s, names.get(s.cluster_id, localize_speaker("Pembicara ?", language)), s.text) for s in segs]


def _members(db: Session, meeting_id: int) -> list[User]:
    return list(db.scalars(select(User).join(MeetingParticipant, MeetingParticipant.user_id == User.id).where(MeetingParticipant.meeting_id == meeting_id)))


def _parse_date(value: str | None) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _store(db: Session, meeting: Meeting, content: MeetingSummary, edited_by: int | None) -> Summary:
    version = (db.scalar(select(func.max(Summary.version)).where(Summary.meeting_id == meeting.id)) or 0) + 1
    row = Summary(meeting_id=meeting.id, version=version, json=content.model_dump(), edited_by=edited_by)
    db.add(row)
    _sync_action_items(db, meeting.id, content)
    db.flush()
    return row


def _sync_action_items(db: Session, meeting_id: int, content: MeetingSummary) -> None:
    """Tugas mengikuti rekap terbaru; status selesai dipertahankan untuk tugas dengan teks yang sama."""
    done_before = {i.text.strip().casefold() for i in db.scalars(select(ActionItem).where(ActionItem.meeting_id == meeting_id, ActionItem.done))}
    db.execute(delete(ActionItem).where(ActionItem.meeting_id == meeting_id))
    members = _members(db, meeting_id)
    for a in content.action_items:
        db.add(
            ActionItem(
                meeting_id=meeting_id,
                text=a.teks,
                owner_user_id=match_owner(a.pic, members),
                owner_label=(a.pic or "").strip() or None,
                due_date=_parse_date(a.tenggat),
                done=a.teks.strip().casefold() in done_before,
                source_segment_ids=a.segment_ids,
            )
        )


def summarize_meeting(db: Session, llm: LLMClient, meeting_id: int) -> Summary:
    meeting = db.get(Meeting, meeting_id)
    language = language_of(meeting.detected_language)  # rekap ditulis dalam bahasa rapat, bukan bahasa pembacanya
    views = _views(db, meeting_id, language)
    if not views:  # tak ada ucapan: rekap kosong, tanpa memanggil LLM
        return _store(db, meeting, MeetingSummary(), None)

    people = [u.name for u in _members(db, meeting_id)]
    total_tokens = sum(len(v.text) + 24 for v in views) / CHARS_PER_TOKEN
    if total_tokens <= SINGLE_CALL_TOKENS:
        content = _ask(llm, build_prompt(views, people, meeting.started_at, title=meeting.title, language=language), {v.id for v in views}, language)
    else:
        parts_views = _chunks(views)
        parts = [
            _ask(llm, build_prompt(pv, people, meeting.started_at, title=meeting.title, part=(i + 1, len(parts_views)), language=language), {v.id for v in pv}, language)
            for i, pv in enumerate(parts_views)
        ]
        content = _merge(llm, parts, language)
    return _store(db, meeting, content, None)


def save_edited_summary(db: Session, meeting: Meeting, user: User, raw: dict) -> Summary:
    valid = {i for (i,) in db.execute(select(Segment.id).where(Segment.meeting_id == meeting.id))}
    content = validate_summary(raw, valid, require_sources=False, reject_unknown=True)
    content.dibuang = 0
    return _store(db, meeting, content, user.id)
