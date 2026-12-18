"""Memproses satu berkas suara tanpa basis data: `python -m metups.pipeline.cli FILE [--language id]`.

Mencetak segmen berlabel pembicara memakai penyedia sesuai PROVIDERS_MODE. Untuk mencoba model dan membandingkan hasil di mesin sendiri.
"""

import argparse
import os
import sys
import tempfile
from pathlib import Path

from metups.config import get_settings
from metups.errors import MetupsError
from metups.media import ffmpeg_to_wav
from metups.pipeline.align import assign_clusters
from metups.providers import LazyProviders


def _clock(seconds: float) -> str:
    total = int(seconds)
    return f"{total // 60:02d}:{total % 60:02d}"


def main(argv: list[str] | None = None, providers=None) -> int:
    parser = argparse.ArgumentParser(prog="metups.pipeline.cli", description="Transkripsi dan pemisahan pembicara satu berkas.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--language", default=None, help="kode bahasa (mis. id); kosong = deteksi otomatis atau ASR_LANGUAGE")
    args = parser.parse_args(argv)
    if not args.file.is_file():
        print(f"Berkas tidak ditemukan: {args.file}", file=sys.stderr)
        return 2

    os.environ.setdefault("SECRET_KEY", "x" * 32)  # Settings mewajibkannya, tetapi CLI tak memakai basis data atau enkripsi
    providers = providers or LazyProviders(get_settings())
    try:
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "audio.wav"
            ffmpeg_to_wav(args.file, wav)
            asr = providers.asr.transcribe(wav, args.language)
            turns = providers.diarizer.diarize(wav)
    except (MetupsError, RuntimeError, OSError) as e:
        print(f"Gagal: {e}", file=sys.stderr)
        return 1

    if not asr:
        print("(tidak ada ucapan terdeteksi)")
        return 0
    names: dict[str | None, str] = {}
    for segment, speaker in assign_clusters(asr, turns):
        if speaker not in names:
            names[speaker] = f"Pembicara {len(names) + 1}" if speaker is not None else "Pembicara ?"
        print(f"[{_clock(segment.start_s)}-{_clock(segment.end_s)}] {names[speaker]}: {segment.text}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
