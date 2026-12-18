"""Alat Comi. `user` selalu berasal dari sesi server, tidak pernah dari argumen model; rapat hanya dilihat lewat `visible_meeting_ids`."""

import re
from collections.abc import Callable
from datetime import date
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import ActionItem, Meeting, User
from metups.errors import InvalidInput
from metups.services import meetings as meetings_svc
from metups.services.search import search_segments
from metups.services.summary import latest_summary, local_date
from metups.services.visibility import visible_meeting_ids

MEETING_LIMIT = 30
ITEM_LIMIT = 50
TRANSCRIPT_HEAD = 30  # segmen awal bila rapat belum punya rekap
QUERY_MAX = 500


def _iso_local(dt) -> str:
    return dt.astimezone(ZoneInfo(get_settings().tz)).isoformat(timespec="minutes")


def list_meetings(db: Session, user: User, date_from: date, date_to: date, participant_id: int | None = None) -> list[dict]:
    rows = meetings_svc.list_meetings(db, user, date_from, date_to, None, limit=500)
    if participant_id is not None:
        rows = [m for m in rows if any(p.user_id == participant_id for p in m.participants)]
    out = []
    for m in rows[:MEETING_LIMIT]:
        summary = latest_summary(db, m.id)
        out.append(
            {
                "meeting_id": m.id,
                "title": m.title,
                "started_at": _iso_local(m.started_at),
                "date": local_date(m.started_at),
                "status": m.status,
                "participants": [{"id": p.user_id, "name": p.user.name} for p in sorted(m.participants, key=lambda p: p.user_id)],
                "summary": summary.json.get("ringkasan") if summary else None,
            }
        )
    return out


def _cited_ids(content: dict) -> set[int]:
    ids: set[int] = set()
    for key in ("keputusan", "action_items", "pertanyaan_terbuka"):
        for item in content.get(key, []):
            ids.update(item.get("segment_ids", []))
    return ids


def get_meeting(db: Session, user: User, meeting_id: int) -> dict:
    meeting = meetings_svc.get_meeting_for(db, user, meeting_id)  # NotFound yang sama untuk rapat tak ada dan tak terlihat
    summary = latest_summary(db, meeting.id)
    segments, clusters = meetings_svc.transcript_of(db, meeting)
    names = {c.id: (name or c.label) for c, name in clusters}
    chosen = [s for s in segments if summary and s.id in _cited_ids(summary.json)]
    truncated = False
    if not chosen:  # tanpa rekap (atau rekap tanpa kutipan): awal transkrip
        chosen, truncated = segments[:TRANSCRIPT_HEAD], len(segments) > TRANSCRIPT_HEAD
    return {
        "meeting_id": meeting.id,
        "title": meeting.title,
        "started_at": _iso_local(meeting.started_at),
        "date": local_date(meeting.started_at),
        "status": meeting.status,
        "participants": [{"id": p.user_id, "name": p.user.name} for p in sorted(meeting.participants, key=lambda p: p.user_id)],
        "summary": {k: v for k, v in summary.json.items() if k != "dibuang"} if summary else None,
        "segments": [
            {"segment_id": s.id, "start_s": s.start_s, "speaker": names.get(s.cluster_id, "Pembicara tak dikenal"), "text": s.text} for s in chosen
        ],
        "transcript_truncated": truncated,
    }


def search_transcript(db: Session, user: User, query: str, date_from: date | None = None, date_to: date | None = None) -> list[dict]:
    return [
        {
            "segment_id": h.segment_id,
            "meeting_id": h.meeting_id,
            "meeting_title": h.meeting_title,
            "start_s": h.start_s,
            "speaker": h.speaker_label,
            "text": h.text,
            "score": h.score,
        }
        for h in search_segments(db, user, query, date_from, date_to)
    ]


def list_action_items(
    db: Session,
    user: User,
    owner_id: int | None = None,
    status: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[dict]:
    """`date_from`/`date_to` membatasi **tenggat**; tugas tanpa tenggat tidak masuk saat rentang diberikan."""
    if status not in (None, "open", "done"):
        raise InvalidInput("status harus 'open' atau 'done'.")
    stmt = (
        select(ActionItem, Meeting.title, User.name)
        .join(Meeting, Meeting.id == ActionItem.meeting_id)
        .outerjoin(User, User.id == ActionItem.owner_user_id)
        .where(ActionItem.meeting_id.in_(visible_meeting_ids(user)))
    )
    if owner_id is not None:
        stmt = stmt.where(ActionItem.owner_user_id == owner_id)
    if status is not None:
        stmt = stmt.where(ActionItem.done.is_(status == "done"))
    if date_from is not None:
        stmt = stmt.where(ActionItem.due_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(ActionItem.due_date <= date_to)
    stmt = stmt.order_by(ActionItem.due_date.asc().nulls_last(), Meeting.started_at.desc(), ActionItem.id).limit(ITEM_LIMIT)
    return [
        {
            "action_item_id": it.id,
            "text": it.text,
            "owner": name or it.owner_label,
            "owner_id": it.owner_user_id,
            "due_date": it.due_date.isoformat() if it.due_date else None,
            "done": it.done,
            "meeting_id": it.meeting_id,
            "meeting_title": title,
            "source_segment_ids": list(it.source_segment_ids),
        }
        for it, title, name in db.execute(stmt)
    ]


# --- skema untuk LLM dan pemanggilan dari keluaran model -----------------------------------------------

_DATE = "Tanggal ISO YYYY-MM-DD, zona waktu Jakarta."


def _spec(name: str, description: str, properties: dict[str, dict], required: list[str]) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required, "additionalProperties": False},
        },
    }


TOOL_SPECS: list[dict] = [
    _spec(
        "list_meetings",
        "Daftar rapat yang boleh dilihat pengguna dalam rentang tanggal (kedua ujung inklusif). Hasil kosong berarti tidak ada rapat pada rentang itu.",
        {
            "date_from": {"type": "string", "description": _DATE + " Awal rentang."},
            "date_to": {"type": "string", "description": _DATE + " Akhir rentang; sama dengan date_from untuk satu hari."},
            "participant_id": {"type": "integer", "description": "Opsional: hanya rapat yang dihadiri orang ini (id dari hasil sebelumnya)."},
        },
        ["date_from", "date_to"],
    ),
    _spec(
        "get_meeting",
        "Rekap lengkap satu rapat (ringkasan, topik, keputusan, action item, pertanyaan terbuka) beserta segmen transkrip yang dikutipnya.",
        {"meeting_id": {"type": "integer", "description": "Id rapat dari list_meetings atau search_transcript."}},
        ["meeting_id"],
    ),
    _spec(
        "search_transcript",
        "Cari segmen transkrip paling relevan (makna dan kata kunci) di rapat yang boleh dilihat pengguna. Tiap hasil punya segment_id untuk dikutip.",
        {
            "query": {"type": "string", "description": "Kata kunci atau pertanyaan singkat."},
            "date_from": {"type": "string", "description": _DATE + " Opsional."},
            "date_to": {"type": "string", "description": _DATE + " Opsional."},
        },
        ["query"],
    ),
    _spec(
        "list_action_items",
        "Daftar action item. date_from/date_to membatasi tenggat (tugas tanpa tenggat tidak ikut bila rentang diberikan).",
        {
            "owner_id": {"type": "integer", "description": "Opsional: hanya tugas milik orang ini."},
            "status": {"type": "string", "enum": ["open", "done"], "description": "Opsional: open = belum selesai, done = selesai."},
            "date_from": {"type": "string", "description": _DATE + " Opsional, batas bawah tenggat."},
            "date_to": {"type": "string", "description": _DATE + " Opsional, batas atas tenggat."},
        },
        [],
    ),
]

_ISO = re.compile(r"\d{4}-\d{2}-\d{2}")


def _as_date(name: str, value: Any) -> date:
    if isinstance(value, str) and _ISO.fullmatch(value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    raise InvalidInput(f"{name} harus berformat YYYY-MM-DD (mis. 2026-12-14) dan tanggalnya harus ada.")


def _as_int(name: str, value: Any) -> int:
    if isinstance(value, bool):
        raise InvalidInput(f"{name} harus berupa angka bulat.")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and re.fullmatch(r"\d+", value.strip()):
        return int(value)
    raise InvalidInput(f"{name} harus berupa angka bulat.")


def _as_text(name: str, value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise InvalidInput(f"{name} tidak boleh kosong.")
    return value.strip()[:QUERY_MAX]


_KINDS: dict[str, Callable[[str, Any], Any]] = {"date": _as_date, "int": _as_int, "text": _as_text, "status": lambda n, v: v}
_TOOLS: dict[str, tuple[Callable[..., Any], dict[str, str]]] = {
    "list_meetings": (list_meetings, {"date_from": "date", "date_to": "date", "participant_id": "int"}),
    "get_meeting": (get_meeting, {"meeting_id": "int"}),
    "search_transcript": (search_transcript, {"query": "text", "date_from": "date", "date_to": "date"}),
    "list_action_items": (list_action_items, {"owner_id": "int", "status": "status", "date_from": "date", "date_to": "date"}),
}
_REQUIRED = {t["function"]["name"]: set(t["function"]["parameters"]["required"]) for t in TOOL_SPECS}


def call_tool(db: Session, user: User, name: str, arguments: dict | None) -> Any:
    """Menjalankan alat dari keluaran model: argumen divalidasi dan diubah tipenya; yang tak dikenal (termasuk `user_id`) ditolak."""
    if name not in _TOOLS:
        raise InvalidInput(f"Alat tidak dikenal: {name}.")
    fn, kinds = _TOOLS[name]
    args = arguments or {}
    if not isinstance(args, dict):
        raise InvalidInput("Argumen alat harus berupa objek JSON.")
    if unknown := sorted(set(args) - set(kinds)):
        raise InvalidInput(f"Argumen tidak dikenal: {', '.join(unknown)}.")
    if missing := sorted(_REQUIRED[name] - set(args)):
        raise InvalidInput(f"Argumen wajib belum diisi: {', '.join(missing)}.")
    kwargs = {k: _KINDS[kinds[k]](k, v) for k, v in args.items() if v is not None or k in _REQUIRED[name]}
    if "date_from" in kwargs and "date_to" in kwargs and kwargs["date_from"] > kwargs["date_to"]:
        raise InvalidInput("date_from harus sebelum atau sama dengan date_to.")
    return fn(db, user, **kwargs)
