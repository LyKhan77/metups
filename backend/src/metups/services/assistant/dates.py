"""Pengurai tanggal berbahasa Indonesia untuk Comi (mode fallback dan jaring pengaman); tanggal numerik selalu hari-bulan-tahun."""

import re
from calendar import monthrange
from datetime import date, timedelta

_MONTHS = {
    "januari": 1, "jan": 1, "februari": 2, "feb": 2, "maret": 3, "mar": 3, "april": 4, "apr": 4, "mei": 5,
    "juni": 6, "jun": 6, "juli": 7, "jul": 7, "agustus": 8, "agu": 8, "agt": 8, "ags": 8,
    "september": 9, "sep": 9, "sept": 9, "oktober": 10, "okt": 10, "november": 11, "nov": 11, "desember": 12, "des": 12,
}  # fmt: skip
_DAYS = {"senin": 0, "selasa": 1, "rabu": 2, "kamis": 3, "jumat": 4, "sabtu": 5, "minggu": 6, "ahad": 6}

_NUMERIC = re.compile(r"(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)")
_ISO = re.compile(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)")
_NAMED = re.compile(r"(?<!\d)(\d{1,2})\s+(" + "|".join(sorted(_MONTHS, key=len, reverse=True)) + r")\b(?:\s+(\d{4})(?!\d))?")
_RELATIVE = re.compile(r"\b(hari ini|kemarin|besok)\b")
_WEEK = re.compile(r"\bminggu (ini|lalu)\b")
_MONTH = re.compile(r"\bbulan (ini|lalu)\b")
_WEEKDAY = re.compile(r"\b(hari\s+)?(" + "|".join(_DAYS) + r")(\s+lalu)?\b")


def _valid(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _named(day: int, month: int, year: int | None, today: date) -> date | None:
    if year is not None:
        return _valid(year, month, day)
    for y in range(today.year, today.year - 9, -1):  # tanpa tahun: kemunculan terbaru yang belum lewat hari ini (29 Feb bisa mundur ke tahun kabisat)
        found = _valid(y, month, day)
        if found and found <= today:
            return found
    return None


def _explicit(text: str, today: date) -> list[date | None]:
    """Semua tanggal eksplisit dalam teks; `None` menandai yang mustahil (mis. 31-02)."""
    found: list[tuple[int, date | None]] = []
    for m in _NUMERIC.finditer(text):
        found.append((m.start(), _valid(int(m[3]), int(m[2]), int(m[1]))))
    for m in _ISO.finditer(text):
        found.append((m.start(), _valid(int(m[1]), int(m[2]), int(m[3]))))
    for m in _NAMED.finditer(text):
        found.append((m.start(), _named(int(m[1]), _MONTHS[m[2]], int(m[3]) if m[3] else None, today)))
    return [d for _, d in sorted(found, key=lambda x: x[0])]


def parse_id_date(text: str, today: date) -> tuple[date, date] | None:
    """Tanggal atau rentang yang disebut dalam `text` (inklusif), atau None bila tak ada atau mustahil.

    Urutan: tanggal eksplisit (dua tanggal = rentang), hari ini/kemarin/besok, minggu/bulan ini/lalu, nama hari.
    Nama hari: yang terbaru sampai hari ini; "lalu" memaksa sebelum hari ini. "Minggu" berarti hari hanya bila didahului "hari".
    """
    text = text.lower()

    dates = _explicit(text, today)
    if dates:
        if None in dates:
            return None  # satu tanggal mustahil membatalkan seluruh pertanyaan; jangan menebak yang lain
        return min(dates), max(dates)  # type: ignore[type-var]

    if m := _RELATIVE.search(text):
        day = today + timedelta(days={"hari ini": 0, "kemarin": -1, "besok": 1}[m[1]])
        return day, day

    if m := _WEEK.search(text):
        start = today - timedelta(days=today.weekday()) - timedelta(days=7 if m[1] == "lalu" else 0)
        return start, start + timedelta(days=6)

    if m := _MONTH.search(text):
        year, month = (today.year, today.month) if m[1] == "ini" else ((today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1))
        return date(year, month, 1), date(year, month, monthrange(year, month)[1])

    for m in _WEEKDAY.finditer(text):
        hari, name, lalu = m[1], m[2], m[3]
        if name == "minggu" and not hari:
            continue  # "minggu" tanpa "hari" adalah pekan (ditangani di atas), bukan Ahad
        back = (today.weekday() - _DAYS[name]) % 7
        if lalu and back == 0:
            back = 7
        day = today - timedelta(days=back)
        return day, day
    return None
