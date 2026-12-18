"""Inti murni pembuat skenario uji suara sintetis: garis waktu, penggabungan WAV, kebenaran dasar (truth) dan perkiraan biaya.
Tanpa jaringan dan tanpa dependensi di luar pustaka standar, supaya bisa diuji tanpa kunci API."""

import io
import json
import random
import wave
from pathlib import Path

SAMPLE_RATE = 16000  # sama dengan keluaran tahap convert aplikasi (WAV 16 kHz mono 16-bit)
DEFAULT_SCENARIOS = Path(__file__).with_name("scenarios.json")


def load_scenarios(path: Path = DEFAULT_SCENARIOS) -> dict[str, dict]:
    return {s["name"]: s for s in json.loads(path.read_text(encoding="utf-8"))}


def gaps_for(scenario: dict) -> list[float]:
    """Jeda setelah tiap giliran: `gap_after_s` pada giliran, atau `gap_s` skenario."""
    return [t.get("gap_after_s", scenario.get("gap_s", 0.4)) for t in scenario["turns"]]


def plan_timeline(durations: list[float], gaps: list[float], lead_s: float) -> list[tuple[float, float]]:
    """(mulai, selesai) tiap klip: setelah jeda awal, lalu jeda giliran sebelumnya."""
    spans, t = [], lead_s
    for duration, gap in zip(durations, gaps, strict=True):
        spans.append((round(t, 6), round(t + duration, 6)))
        t += duration + gap
    return spans


def _frames(clip: bytes) -> bytes:
    with wave.open(io.BytesIO(clip)) as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (SAMPLE_RATE, 1, 2):
            raise ValueError("Klip harus WAV 16 kHz mono 16-bit (hasil ffmpeg -ar 16000 -ac 1).")
        return w.readframes(w.getnframes())


def join(scenario: dict, clips: list[bytes]) -> tuple[bytes, list[tuple[float, float]]]:
    """Menyambung klip per giliran menjadi satu rekaman dengan jeda awal, jeda antar giliran, dan senyap di ujung.
    Mengembalikan (WAV, rentang waktu tiap giliran). Rentang dihitung dari jumlah sampel agar tepat."""
    if len(clips) != len(scenario["turns"]):
        raise ValueError(f"Skenario {scenario['name']} punya {len(scenario['turns'])} giliran, klipnya {len(clips)}.")
    frames = [_frames(c) for c in clips]
    durations = [len(f) / 2 / SAMPLE_RATE for f in frames]
    gaps = gaps_for(scenario)
    spans = plan_timeline(durations, gaps, scenario.get("lead_s", 0.5))
    silence = lambda seconds: b"\x00\x00" * round(seconds * SAMPLE_RATE)
    out = bytearray(silence(scenario.get("lead_s", 0.5)))
    for f, gap in zip(frames, gaps, strict=True):
        out += f + silence(gap)
    out = out[: len(out) - 2 * round(gaps[-1] * SAMPLE_RATE)] + silence(scenario.get("tail_silence_s", 0.0))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(bytes(out))
    return buf.getvalue(), spans


def truth(scenario: dict, spans: list[tuple[float, float]], total_s: float) -> dict:
    """Kebenaran dasar: siapa berbicara apa dan kapan. Dasar WER, kemurnian klaster, dan uji ambang suara."""
    return {
        "scenario": scenario["name"],
        "description": scenario.get("description", ""),
        "synthetic": True,  # TTS bersih tanpa derau ruangan: hasil ukur tak boleh dibaca sebagai akurasi rapat nyata
        "speakers": scenario["speakers"],
        "enrolled": sorted(scenario.get("enrolment", {})),
        "duration_s": round(total_s, 3),
        "tail_silence_s": scenario.get("tail_silence_s", 0.0),
        "turns": [{"speaker": t["speaker"], "start_s": round(s, 3), "end_s": round(e, 3), "text": t["text"]} for t, (s, e) in zip(scenario["turns"], spans, strict=True)],
    }


def reference_text(scenario: dict) -> str:
    return "".join(f"{t['speaker']}: {t['text']}\n" for t in scenario["turns"])


def count_characters(scenario: dict) -> int:
    turns = sum(len(t["text"]) for t in scenario["turns"])
    enrol = sum(len(s) for sentences in scenario.get("enrolment", {}).values() for s in sentences)
    return turns + enrol


def estimate_credits(scenario: dict, multiplier: float | None) -> float:
    """Kredit ElevenLabs ditagih per karakter dikali pengali model; tanpa data model dianggap 1 (jangan menganggap gratis)."""
    return count_characters(scenario) * (1.0 if multiplier is None else multiplier)


_TOPICS = [
    "Rilis versi {v} digeser ke tanggal {d} Desember karena pengujian pembayaran belum selesai.",
    "Saya minta {n} orang dari tim {t} membantu menutup {k} tiket prioritas sebelum hari Kamis.",
    "Anggaran kuartal ini tersisa {m} juta rupiah, jadi pembelian lisensi baru kita tunda dulu.",
    "Pelanggan melaporkan {k} keluhan soal unggahan yang lambat, dan sebagian besar terjadi setelah jam {j} malam.",
    "Keputusannya: kita pakai penyedia {p} untuk notifikasi, dan evaluasinya dibahas lagi tanggal {d}.",
    "Siapa yang bisa memastikan data bulan {b} sudah dicadangkan sebelum migrasi dimulai?",
    "Dari sisi desain, alur pendaftaran dipangkas dari {k} langkah menjadi tiga langkah.",
    "Catat ya, tenggat laporan akhir adalah {d} Desember pukul {j} sore, bukan hari Jumat.",
]
_FILLER = ["Oke, saya catat.", "Setuju.", "Baik, nanti saya kabari.", "Ada yang keberatan?", "Tidak ada, lanjut."]


def long_scenario(speakers: list[str], target_chars: int, seed: int = 7) -> dict:
    """Skenario panjang deterministik dari templat (uji beban memori GPU dan rapat panjang). Mulai dari ~900 karakter per menit bicara."""
    rng = random.Random(seed)
    names = {"v": ["2.4", "3.0", "3.1"], "t": ["produk", "dukungan", "infrastruktur"], "p": ["Alfa", "Bima", "Cakra"], "b": ["November", "Oktober", "September"]}
    turns, chars = [], 0
    while chars < target_chars:
        text = rng.choice(_TOPICS).format(
            v=rng.choice(names["v"]), d=rng.randint(10, 28), n=rng.randint(2, 6), t=rng.choice(names["t"]), k=rng.randint(3, 12),
            m=rng.randint(15, 90), j=rng.randint(5, 11), p=rng.choice(names["p"]), b=rng.choice(names["b"]),
        )
        turns.append({"speaker": rng.choice(speakers), "text": text})
        chars += len(text)
        if rng.random() < 0.5:
            filler = rng.choice(_FILLER)
            turns.append({"speaker": rng.choice(speakers), "text": filler})
            chars += len(filler)
    return {"name": "panjang", "description": "Rapat panjang dari templat (uji beban).", "speakers": speakers, "gap_s": 0.5, "lead_s": 1.0, "tail_silence_s": 3.0, "turns": turns}
