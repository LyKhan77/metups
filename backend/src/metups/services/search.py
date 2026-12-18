"""Pencarian transkrip gabungan (vektor + kata kunci) untuk Comi. Selalu dibatasi `visible_meeting_ids`."""

import logging
import re
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import Date, case, cast, func, literal, or_, select
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import Meeting, Segment, SpeakerCluster, User
from metups.providers.embeddings import get_text_embedder
from metups.services.visibility import visible_meeting_ids

log = logging.getLogger(__name__)

W_VECTOR, W_KEYWORD = 0.6, 0.4
VECTOR_MIN = 0.45  # kemiripan minimum agar hasil vektor murni ikut; belum dikalibrasi pada bge-m3 sungguhan (lihat TODO S8.1)
UNKNOWN_SPEAKER = "Pembicara tak dikenal"
_WORD = re.compile(r"\w+")
_STOP = frozenset(
    "apa yang dan dari untuk dengan itu ini saya kamu adalah tolong bagaimana kapan siapa mengapa kenapa pada akan sudah belum atau juga ada tentang soal rapat meeting".split()
)
_UNSET: Any = object()


@dataclass(frozen=True)
class SegmentHit:
    segment_id: int
    meeting_id: int
    meeting_title: str
    start_s: float
    speaker_label: str
    text: str
    score: float


def _terms(query: str) -> list[str]:
    seen: dict[str, None] = {}
    for w in _WORD.findall(query.lower()):
        if len(w) >= 3 and w not in _STOP:
            seen.setdefault(w)
    return list(seen)


def _query_vector(query: str, embedder: Any) -> list[float] | None:
    if embedder is _UNSET:
        embedder = get_text_embedder(get_settings())
    if embedder is None:
        return None
    try:
        (vec,) = embedder.embed_texts([query])
    except Exception:  # noqa: BLE001 - pertanyaan tetap harus terjawab lewat kata kunci
        log.warning("Embedding pertanyaan gagal; pencarian memakai kata kunci saja.", exc_info=True)
        return None
    return vec if any(vec) else None


def search_segments(
    db: Session,
    user: User,
    query: str,
    date_from: date | None,
    date_to: date | None,
    limit: int = 8,
    *,
    embedder: Any = _UNSET,
) -> list[SegmentHit]:
    """Segmen terbaik untuk `query` pada rapat yang terlihat oleh `user` (tanggal menurut zona waktu Jakarta, batas inklusif).

    Skor = 0,6 x kemiripan kosinus + 0,4 x porsi kata kunci yang muncul sebagai kata utuh. `embedder=None` memaksa kata kunci saja.
    """
    query = query.strip()
    if not query:
        return []
    terms = _terms(query)
    qvec = _query_vector(query, embedder)
    keyword = sum(case((Segment.text.op("~*")(rf"\m{t}\M"), 1.0), else_=0.0) for t in terms) / float(len(terms)) if terms else literal(0.0)
    vector = func.coalesce(func.greatest(0.0, 1.0 - Segment.embedding.cosine_distance(qvec)), 0.0) if qvec is not None else literal(0.0)
    score = (W_VECTOR * vector + W_KEYWORD * keyword).label("score")

    # shortcut: urut penuh atas kandidat yang terlihat (tanpa indeks HNSW); cukup untuk puluhan ribu segmen, ganti ANN bila lebih.
    stmt = (
        select(
            Segment.id,
            Meeting.id,
            Meeting.title,
            Segment.start_s,
            func.coalesce(User.name, SpeakerCluster.label, UNKNOWN_SPEAKER),
            Segment.text,
            score,
        )
        .join(Meeting, Meeting.id == Segment.meeting_id)
        .outerjoin(SpeakerCluster, SpeakerCluster.id == Segment.cluster_id)
        .outerjoin(User, User.id == SpeakerCluster.user_id)
        .where(Segment.meeting_id.in_(visible_meeting_ids(user)))
        .where(or_(keyword > 0, vector >= VECTOR_MIN))
        .order_by(score.desc(), Meeting.started_at.desc(), Segment.id)
        .limit(limit)
    )
    local_day = cast(func.timezone(get_settings().tz, Meeting.started_at), Date)
    if date_from is not None:
        stmt = stmt.where(local_day >= date_from)
    if date_to is not None:
        stmt = stmt.where(local_day <= date_to)
    return [SegmentHit(*row[:6], score=round(float(row[6]), 4)) for row in db.execute(stmt)]
