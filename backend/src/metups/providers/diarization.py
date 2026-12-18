"""Pemisahan pembicara. Pyannote butuh token Hugging Face dan persetujuan lisensi (S1.4); sebelum itu dipakai satu pembicara."""

import wave
from pathlib import Path

from metups.providers.base import Turn


class SingleSpeakerDiarizer:
    """Seluruh rekaman dianggap satu pembicara ("Pembicara 1"). Jujur dan berguna: transkrip, rekap, dan Comi tetap jalan; yang hilang
    hanya pemisahan antarpembicara dan pengenalan suara, yang bisa diberi nama manual di halaman rapat."""

    def diarize(self, wav: Path) -> list[Turn]:
        with wave.open(str(wav), "rb") as w:
            duration = w.getnframes() / w.getframerate()
        return [Turn(0.0, round(duration, 2), "SPEAKER_00")] if duration > 0 else []
