#!/usr/bin/env python3
"""Pilih model transkripsi (Whisper) yang cocok dengan perangkat ini dan tulis ke .env. Hanya pustaka standar Python, tanpa Docker dan tanpa uv sync:

    python scripts/setup-asr.py              # interaktif (versi teks; antarmuka utama: node scripts/setup-asr.mjs, perlu Node.js 22+)
    python scripts/setup-asr.py --yes        # terima rekomendasi
    python scripts/setup-asr.py --help

Logikanya ada di backend/src/metups/setup_asr.py."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend" / "src"))

from metups.setup_asr import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
