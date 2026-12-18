"""Penyedia demo: isi sintetis yang deterministik, hanya untuk mencoba antarmuka tanpa GPU (PROVIDERS_MODE=demo).

Teksnya bukan hasil pengenalan ucapan. Setiap kalimat diberi tanda "(demo)" agar tak pernah dikira transkrip asli.
"""
import wave
from pathlib import Path

from metups.providers.base import AsrSegment, Turn

SENTENCES = [
    "Kita mulai dengan meninjau target minggu ini",
    "Menurut saya jadwal rilis perlu digeser satu hari",
    "Setuju, tim dukungan perlu diberi kabar lebih dulu",
    "Siapa yang menyiapkan catatan rilisnya",
    "Biar saya yang kerjakan sebelum Jumat",
    "Baik, kita catat sebagai tugas dengan tenggat Jumat",
]
SEGMENT_S = 5.0
TURN_S = 12.0


def _duration(wav: Path) -> float:
    try:
        with wave.open(str(wav), "rb") as w:
            return w.getnframes() / w.getframerate()
    except (wave.Error, EOFError) as e:
        raise RuntimeError(f"Penyedia demo tak bisa membaca {wav.name}: {e}") from e


class DemoASR:
    last_language: str | None = None

    def transcribe(self, wav: Path, language: str | None) -> list[AsrSegment]:
        self.last_language = language or "id"  # kalimat demo berbahasa Indonesia
        total = _duration(wav)
        out: list[AsrSegment] = []
        start, i = 0.0, 0
        while start < total:
            end = min(start + SEGMENT_S, total)
            out.append(AsrSegment(round(start, 2), round(end, 2), f"{SENTENCES[i % len(SENTENCES)]} (demo)"))
            start, i = end, i + 1
        return out


class DemoDiarizer:
    def diarize(self, wav: Path) -> list[Turn]:
        total = _duration(wav)
        out: list[Turn] = []
        start, i = 0.0, 0
        while start < total:
            end = min(start + TURN_S, total)
            out.append(Turn(round(start, 2), round(end, 2), f"SPEAKER_{i % 2:02d}"))
            start, i = end, i + 1
        return out


class DemoEmbedder:
    """Embedder demo: profil energi spektrum per pita frekuensi. Cukup untuk membedakan nada atau suara yang
    jauh berbeda; BUKAN pengenal pembicara sungguhan (itu embedder pyannote di S6.4)."""

    BANDS = 48
    MAX_S = 30.0

    def embed(self, wav: Path, start_s: float, end_s: float) -> list[float]:
        import numpy as np

        try:
            with wave.open(str(wav), "rb") as w:
                rate = w.getframerate()
                w.setpos(min(int(start_s * rate), w.getnframes()))
                frames = w.readframes(int(min(end_s - start_s, self.MAX_S) * rate))
        except (wave.Error, EOFError) as e:
            raise RuntimeError(f"Penyedia demo tak bisa membaca {wav.name}: {e}") from e
        samples = np.frombuffer(frames, dtype="<i2").astype(float) / 32768.0
        if samples.size < 512:
            samples = np.pad(samples, (0, 512 - samples.size))
        spectrum = np.abs(np.fft.rfft(samples * np.hanning(samples.size)))
        freqs = np.fft.rfftfreq(samples.size, 1 / rate)
        edges = np.geomspace(60, 7000, self.BANDS + 1)
        bands = np.array([spectrum[(freqs >= lo) & (freqs < hi)].sum() for lo, hi in zip(edges[:-1], edges[1:], strict=True)])
        profile = np.log1p(bands * 50)
        return (profile - profile.mean()).tolist()


class DemoLLM:
    """LLM demo: rekap sintetis yang sah dan bersumber pada segmen sungguhan dari prompt. Hanya untuk mencoba antarmuka."""

    def chat(self, messages, tools=None, json_mode=False, stream=False):
        import json
        import re

        from metups.providers.base import ChatResult

        if tools is not None or "Kamu Comi" in messages[0]["content"]:
            return self._chat(messages, tools)
        system, user = messages[0]["content"], messages[-1]["content"]
        if "Gabungkan ringkasan" in system:
            body: dict = {"ringkasan": "Ringkasan gabungan (demo) dari seluruh bagian rapat."}
        else:
            ids = [int(i) for i in re.findall(r"^\[S(\d+) ", user, re.MULTILINE)]
            people = (re.search(r"^Peserta: (.*)$", user, re.MULTILINE) or [None, ""])[1].split(", ")
            first, last = (ids[0], ids[-1]) if ids else (0, 0)
            body = {
                "ringkasan": f"Ringkasan contoh (demo): rapat ini memuat {len(ids)} ucapan. Isi ini sintetis, bukan hasil pemahaman model.",
                "topik": [{"judul": "Topik contoh (demo)", "mulai_s": 0, "akhir_s": 60}],
                "keputusan": [{"teks": "Keputusan contoh (demo)", "segment_ids": [first]}] if ids else [],
                "action_items": [{"teks": "Tugas contoh (demo)", "pic": people[0] or None, "tenggat": None, "segment_ids": [ids[min(1, len(ids) - 1)]]}] if ids else [],
                "pertanyaan_terbuka": [{"teks": "Pertanyaan contoh (demo)?", "segment_ids": [last]}] if ids else [],
            }
        text = json.dumps(body, ensure_ascii=False)
        return ChatResult(content=text, tool_calls=[], finish_reason="stop", message={"role": "assistant", "content": text})

    def _chat(self, messages, tools):
        """Comi demo: memanggil satu alat menurut pertanyaan, lalu menjawab dengan kutipan dari hasil alat. Bukan pemahaman model."""
        import json
        import re
        from datetime import datetime
        from zoneinfo import ZoneInfo

        from metups.config import get_settings
        from metups.providers.base import ChatResult, ToolCall
        from metups.services.assistant.dates import parse_id_date

        def say(text: str) -> ChatResult:
            return ChatResult(content=text, tool_calls=[], finish_reason="stop", message={"role": "assistant", "content": text})

        def call(name: str, args: dict) -> ChatResult:
            tc = ToolCall(id="demo-1", name=name, arguments=args)
            msg = {"role": "assistant", "content": None, "tool_calls": [{"id": "demo-1", "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}]}
            return ChatResult(content="", tool_calls=[tc], finish_reason="tool_calls", message=msg)

        last = messages[-1]["content"] or ""
        if messages[-1]["role"] == "tool" or "<<DATA_RAPAT>>" in last:
            if m := re.search(r'"(?:segment_id|source_segment_ids|segment_ids)":\s*\[?(\d+)', last):
                return say(f"Contoh jawaban (demo): ada bahasan yang relevan di rapat kamu [S{m[1]}]. Isi ini sintetis, bukan pemahaman model.")
            if tools is not None and '"meeting_id"' in last and '"transcript_truncated"' not in last:
                return call("get_meeting", {"meeting_id": int(re.search(r'"meeting_id":\s*(\d+)', last)[1])})
            return say("Contoh jawaban (demo): datanya ada, tetapi tanpa sumber yang bisa dikutip.")
        today = datetime.now(ZoneInfo(get_settings().tz)).date()
        if span := parse_id_date(last, today):
            return call("list_meetings", {"date_from": span[0].isoformat(), "date_to": span[1].isoformat()})
        return call("search_transcript", {"query": last})
