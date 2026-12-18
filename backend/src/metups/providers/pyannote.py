"""Pemisahan pembicara dan pengenal suara nyata dengan pyannote.audio (extra `pyannote`, butuh token Hugging Face).

Model bergerbang: pemilik token harus menyetujui syaratnya di halaman model. Audio dikirim ke model sebagai kamus
{"waveform", "sample_rate"} (hasil tahap convert: WAV 16 kHz mono), sehingga torchcodec tak dibutuhkan.
Semua sentuhan ke torch dan pyannote ada di fungsi `_...` di bawah agar adaptornya bisa diuji tanpa keduanya.
"""

import importlib.util
import logging
import math
import wave
from pathlib import Path
from typing import Any

import numpy as np

from metups.providers.base import Turn

log = logging.getLogger(__name__)

DIARIZATION_MODEL = "pyannote/speaker-diarization-community-1"
EMBEDDING_MODEL = "pyannote/wespeaker-voxceleb-resnet34-LM"
_GATED = ("GatedRepoError", "RepositoryNotFoundError")


def available() -> bool:
    try:
        return importlib.util.find_spec("pyannote.audio") is not None
    except (ImportError, ValueError):
        return False


def _missing_package() -> RuntimeError:
    return RuntimeError("Paket pyannote.audio belum terpasang (pasang extra `pyannote`: uv sync --extra pyannote).")


def _refused(model: str, e: Exception) -> Exception:
    """Model bergerbang atau token salah: pesan yang bisa ditindaklanjuti, tanpa isi galat asli (bisa memuat token)."""
    text = str(e).lower()
    if type(e).__name__ in _GATED or any(k in text for k in ("gated", "401", "403", "cannot access")):
        return RuntimeError(
            f"Model {model} tidak bisa diakses. Setujui syarat penggunaannya di https://hf.co/{model} dengan akun pemilik HF_TOKEN, "
            "dan pastikan token benar (jenis read)."
        )
    return e


def _cuda_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except ImportError:
        return False


def _device(requested: str) -> str:
    return ("cuda" if _cuda_available() else "cpu") if requested == "auto" else requested


def _waveform(wav: Path) -> dict[str, Any]:
    import torch

    with wave.open(str(wav), "rb") as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (16000, 1, 2):
            raise RuntimeError("Audio harus WAV 16 kHz mono 16-bit (hasil tahap convert).")
        raw = w.readframes(w.getnframes())
    data = np.frombuffer(raw, dtype="<i2").astype("float32") / 32768.0
    return {"waveform": torch.from_numpy(data).unsqueeze(0), "sample_rate": 16000}


def _segment(start: float, end: float) -> Any:
    from pyannote.core import Segment

    return Segment(start, end)


def _load_pipeline(model: str, token: str, device: str) -> Any:
    try:
        import torch
        from pyannote.audio import Pipeline
    except ImportError:
        raise _missing_package() from None
    pipeline = Pipeline.from_pretrained(model, token=token)
    if pipeline is None:  # pyannote 3.x mengembalikan None, bukan melempar, untuk model yang tak bisa diakses
        raise PermissionError("gated")
    return pipeline.to(torch.device(device))


def _load_inference(model: str, token: str, device: str) -> Any:
    try:
        import torch
        from pyannote.audio import Inference, Model
    except ImportError:
        raise _missing_package() from None
    loaded = Model.from_pretrained(model, token=token)
    if loaded is None:
        raise PermissionError("gated")
    return Inference(loaded, window="whole", device=torch.device(device))


def _guarded(model: str, load: Any) -> Any:
    """Memuat model; galat akses (syarat belum disetujui, token salah) menjadi pesan yang bisa ditindaklanjuti tanpa isi galat asli."""
    try:
        return load()
    except Exception as e:  # noqa: BLE001 - yang bukan galat akses dilempar ulang apa adanya
        refused = _refused(model, e)
        if refused is e:
            raise
        raise refused from None


def _tracks(annotation: Any):
    """(mulai, selesai, label) dari `Annotation` (itertracks) maupun iterasi pasangan gaya pyannote 4."""
    if hasattr(annotation, "itertracks"):
        for segment, _track, label in annotation.itertracks(yield_label=True):
            yield segment.start, segment.end, label
    else:
        for segment, label in annotation:
            yield segment.start, segment.end, label


class PyannoteDiarizer:
    """Giliran bicara per pembicara. Memakai `exclusive_speaker_diarization` (tanpa tumpang tindih) bila ada, karena itu yang
    disarankan pyannote untuk disejajarkan dengan transkrip."""

    def __init__(self, hf_token: str, device: str = "auto", model: str = DIARIZATION_MODEL):
        self.hf_token, self.device, self.model = hf_token, device, model
        self._pipeline: Any = None

    def diarize(self, wav: Path) -> list[Turn]:
        if self._pipeline is None:
            self._pipeline = _guarded(self.model, lambda: _load_pipeline(self.model, self.hf_token, _device(self.device)))
        output = self._pipeline(_waveform(wav))
        annotation = getattr(output, "exclusive_speaker_diarization", None) or getattr(output, "speaker_diarization", output)
        turns = [Turn(round(start, 2), round(end, 2), str(label)) for start, end, label in _tracks(annotation)]
        return sorted(turns, key=lambda t: (t.start_s, t.end_s))


class PyannoteEmbedder:
    """Vektor suara (wespeaker) untuk satu jendela waktu. Audio yang sama didekode sekali, berapa pun jendelanya."""

    def __init__(self, hf_token: str, device: str = "auto", model: str = EMBEDDING_MODEL):
        self.hf_token, self.device, self.model = hf_token, device, model
        self._inference: Any = None
        self._audio: tuple[tuple[Path, int, int], dict[str, Any]] | None = None

    def _decoded(self, wav: Path) -> dict[str, Any]:
        try:
            st = wav.stat()
        except OSError:
            return _waveform(wav)  # berkas tak ada: biarkan dekoder yang melapor, tanpa cache
        key = (wav, st.st_mtime_ns, st.st_size)
        if self._audio is None or self._audio[0] != key:
            self._audio = (key, _waveform(wav))
        return self._audio[1]

    def embed(self, wav: Path, start_s: float, end_s: float) -> list[float]:
        if start_s < 0 or end_s <= start_s:
            raise ValueError(f"Jendela suara tidak sah: {start_s} sampai {end_s}.")
        if self._inference is None:
            self._inference = _guarded(self.model, lambda: _load_inference(self.model, self.hf_token, _device(self.device)))
        audio, window = self._decoded(wav), _segment(start_s, end_s)
        for attempt in (1, 2):
            vector = np.asarray(self._inference.crop(audio, window), dtype=float).ravel()
            if vector.size and all(math.isfinite(x) for x in vector):
                return [float(x) for x in vector]
            if attempt == 1:  # di GPU sungguhan, panggilan yang sama sesekali memberi NaN lalu benar pada ulangan
                log.warning("Embedding suara %.2f-%.2f detik tidak valid (kosong atau non-finite); mengulang sekali.", start_s, end_s)
        raise RuntimeError("Embedding suara tidak valid (kosong atau memuat angka non-finite) setelah satu ulangan.")
