from collections import defaultdict
from dataclasses import dataclass
from math import inf

from metups.providers.base import AsrSegment, Turn


def assign_clusters(segments: list[AsrSegment], turns: list[Turn]) -> list[tuple[AsrSegment, str | None]]:
    """Memasangkan tiap segmen ASR dengan pembicara yang tumpang tindihnya terbesar (dijumlahkan per pembicara).
    Seri dimenangkan pembicara yang pertama kali bicara; tanpa tumpang tindih hasilnya None.
    Segmen berdurasi nol dipasangkan dengan giliran yang sedang berlangsung pada saat itu."""
    first_start: dict[str, float] = {}
    for t in turns:
        first_start[t.speaker] = min(first_start.get(t.speaker, inf), t.start_s)

    out: list[tuple[AsrSegment, str | None]] = []
    for seg in segments:
        overlap: dict[str, float] = defaultdict(float)
        for t in turns:
            amount = min(seg.end_s, t.end_s) - max(seg.start_s, t.start_s)
            if amount > 0:
                overlap[t.speaker] += amount
        if not overlap and seg.end_s <= seg.start_s:
            for t in turns:
                if t.start_s <= seg.start_s < t.end_s:
                    overlap[t.speaker] = 0.0
        best = max(overlap, key=lambda s: (overlap[s], -first_start[s])) if overlap else None
        out.append((seg, best))
    return out


@dataclass(frozen=True)
class KeptSpeaker:
    """Pembicara dari hasil lama yang punya informasi (nama kustom atau orang terpasang), beserta kapan ia bicara."""

    label: str
    user_id: int | None
    spans: tuple[tuple[float, float], ...]


def _overlap(a: list[tuple[float, float]] | tuple[tuple[float, float], ...], b: list[tuple[float, float]] | tuple[tuple[float, float], ...]) -> float:
    return sum(max(0.0, min(e1, e2) - max(s1, s2)) for s1, e1 in a for s2, e2 in b)


def carry_over_names(kept: list[KeptSpeaker], fresh: dict[str, list[tuple[float, float]]], min_share: float = 0.5) -> dict[str, KeptSpeaker]:
    """Setelah proses ulang, pembicara baru mewarisi nama pembicara lama yang tumpang tindih waktunya paling besar.
    Satu nama hanya untuk satu pembicara baru (yang tumpang tindihnya terbesar), dan tumpang tindih harus mencakup
    sedikitnya `min_share` dari waktu bicara pembicara baru; selebihnya tetap bernomor tanpa nama."""
    pairs: list[tuple[float, str, int]] = []
    for key, spans in fresh.items():
        total = sum(e - s for s, e in spans)
        if total <= 0:
            continue
        for i, old in enumerate(kept):
            amount = _overlap(spans, old.spans)
            if amount > 0 and amount >= min_share * total:
                pairs.append((amount, key, i))
    out: dict[str, KeptSpeaker] = {}
    used: set[int] = set()
    for _, key, i in sorted(pairs, key=lambda p: -p[0]):
        if key not in out and i not in used:
            out[key] = kept[i]
            used.add(i)
    return out
