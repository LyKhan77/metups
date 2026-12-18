"""Pembungkus ffmpeg yang dipakai bersama (tahap convert dan contoh suara)."""
import os
import subprocess
from pathlib import Path


def ffmpeg_to_wav(src: Path, dst: Path, timeout: int = 3600) -> None:
    """Mengubah audio apa pun menjadi WAV 16 kHz mono PCM. Ditulis ke berkas sementara lalu diganti atomik."""
    tmp = dst.with_name(dst.stem + ".tmp.wav")
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-protocol_whitelist", "file", "-i", str(src),
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", str(tmp),
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    except FileNotFoundError as e:
        raise RuntimeError("ffmpeg tidak ditemukan di server; pasang ffmpeg.") from e
    if result.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg gagal mengubah audio: {result.stderr.strip()[-300:]}")
    os.replace(tmp, dst)  # atomik: berkas tujuan tak pernah terbaca setengah jadi
