import re
import unicodedata
from datetime import datetime
from zoneinfo import ZoneInfo

from metups.config import get_settings
from metups.i18n import language_of, localize_speaker
from metups.db.models import Meeting, Segment, SpeakerCluster, Summary, User
from metups.services.summary import MeetingSummary, clock, local_date

# Judul ekspor mengikuti bahasa akun yang mengekspor; isi rekap ditulis dalam bahasa rapat dan tak diterjemahkan.
_TEXT = {
    "id": {
        "summary": "Ringkasan", "topics": "Topik", "decisions": "Keputusan", "actions": "Action item", "questions": "Pertanyaan terbuka",
        "empty": "_Tidak ada isi yang bisa dirangkum._", "owner": ", PIC: {name}", "owner_unclear": ", PIC belum jelas", "due": ", tenggat {date}",
        "footer": "Dibuat oleh Metups. Versi rekap {version}{edited}.", "edited": " (disunting)", "due_format": "%d-%m-%Y",
    },
    "en": {
        "summary": "Summary", "topics": "Topics", "decisions": "Decisions", "actions": "Action items", "questions": "Open questions",
        "empty": "_There is nothing to summarise._", "owner": ", owner: {name}", "owner_unclear": ", owner unclear", "due": ", due {date}",
        "footer": "Created by Metups. Summary version {version}{edited}.", "edited": " (edited)", "due_format": "%Y-%m-%d",
    },
}


def slug(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")[:60] or "rapat"


def filename(meeting: Meeting) -> str:
    return f"rekap-{slug(meeting.title)}-{meeting.started_at.astimezone(ZoneInfo(get_settings().tz)):%Y-%m-%d}.md"


def _cite(ids: list[int], segments: dict[int, Segment], names: dict[int | None, str], locale: str = "id") -> str:
    cites = [f"[{clock(segments[i].start_s)} {names.get(segments[i].cluster_id, localize_speaker('Pembicara ?', locale))}]" for i in ids[:3] if i in segments]
    return (" " + " ".join(cites)) if cites else ""


def to_markdown(
    meeting: Meeting,
    summary: Summary,
    segments: list[Segment],
    clusters: list[tuple[SpeakerCluster, str | None]],
    participants: list[User],
    items: list,
    locale: str = "id",
) -> str:
    locale = language_of(locale)
    tx = _TEXT[locale]
    content = MeetingSummary.model_validate(summary.json)
    by_id = {s.id: s for s in segments}
    names: dict[int | None, str] = {c.id: (user_name or localize_speaker(c.label, locale)) for c, user_name in clusters}
    local: datetime = meeting.started_at.astimezone(ZoneInfo(get_settings().tz))
    lines = [
        f"# {meeting.title}",
        "",
        f"{local_date(meeting.started_at, locale)} · {local:%H:%M} · {', '.join(u.name for u in participants)}",
        "",
        f"## {tx['summary']}",
        "",
        content.ringkasan or tx["empty"],
    ]
    if content.topik:
        lines += ["", f"## {tx['topics']}", ""] + [f"- {t.judul} ({clock(t.mulai_s)} – {clock(t.akhir_s)})" for t in content.topik]
    if content.keputusan:
        lines += ["", f"## {tx['decisions']}", ""] + [f"- {k.teks}{_cite(k.segment_ids, by_id, names, locale)}" for k in content.keputusan]
    if content.action_items or items:
        lines += ["", f"## {tx['actions']}", ""]
        for it in items:
            owner = tx["owner"].format(name=it.owner_name or it.owner_label) if (it.owner_name or it.owner_label) else tx["owner_unclear"]
            due = tx["due"].format(date=it.due_date.strftime(tx["due_format"])) if it.due_date else ""
            lines.append(f"- [{'x' if it.done else ' '}] {it.text}{owner}{due}{_cite(it.source_segment_ids, by_id, names, locale)}")
    if content.pertanyaan_terbuka:
        lines += ["", f"## {tx['questions']}", ""] + [f"- {q.teks}{_cite(q.segment_ids, by_id, names, locale)}" for q in content.pertanyaan_terbuka]
    lines += ["", "---", tx["footer"].format(version=summary.version, edited=tx["edited"] if summary.edited_by else ""), ""]
    return "\n".join(lines)
