"""ASR nyata dengan faster-whisper (CTranslate2). Paketnya ada di extra `asr` agar image dan lingkungan dev tanpa ASR tetap ringan."""

import logging
from collections.abc import Callable
from pathlib import Path
from typing import Any

from metups.providers.base import AsrSegment

log = logging.getLogger(__name__)

_CUDA_HINTS = ("cublas", "cudnn", "cuda", "libcu")  # penanda galat pustaka GPU yang hilang atau tak cocok
_NOT_INSTALLED = "Paket faster-whisper belum terpasang (pasang extra `asr`: uv sync --extra asr)."

LANGUAGES = ("id", "en")  # satu-satunya bahasa yang didukung; urutan menentukan pemenang saat seri
DEFAULT_LANGUAGE = "id"
SAMPLE_RATE = 16000
WINDOW_S = 30  # jendela masukan Whisper
MAX_WINDOWS = 3  # jendela ucapan yang diperiksa untuk menebak bahasa; shortcut: satu bahasa per rapat, ganti-bahasa di tengah rapat tak terdeteksi


def pick_language(windows: list[list[tuple[str, float]]], allowed: tuple[str, ...] = LANGUAGES, default: str = DEFAULT_LANGUAGE) -> str:
    """Probabilitas Whisper per jendela -> satu bahasa dari `allowed`. Bahasa lain dibuang: Whisper sering menamai bahasa
    Indonesia "ms", "jw" atau "su", dan hasil itu tak berguna bagi pengguna. Tak ada bukti sama sekali: `default`."""
    score = dict.fromkeys(allowed, 0.0)
    for probs in windows:
        for lang, p in probs:
            if lang in score:
                score[lang] += p
    best = max(allowed, key=score.__getitem__)
    return best if score[best] > 0 else default


def _load_speech(wav: Path) -> Any:
    """Bagian berucap dari berkas (VAD Silero milik faster-whisper), 16 kHz mono float32, tersambung tanpa jeda."""
    try:
        import numpy as np
        from faster_whisper.audio import decode_audio
        from faster_whisper.vad import collect_chunks, get_speech_timestamps
    except ImportError as e:
        raise RuntimeError(_NOT_INSTALLED) from e
    audio = decode_audio(str(wav), sampling_rate=SAMPLE_RATE)
    chunks = get_speech_timestamps(audio)
    if not chunks:
        return np.zeros(0, dtype="float32")
    speech, _ = collect_chunks(audio, chunks)
    return np.concatenate(speech, axis=0)


class FasterWhisperASR:
    """Model dimuat saat dipakai pertama kali (mengunduh dari Hugging Face bila belum ada di cache), bukan saat objek dibuat.

    Bahasa: argumen `transcribe`, lalu `language` konstruktor; bila keduanya kosong, ditebak dari beberapa jendela ucapan
    dan dibatasi ke Indonesia atau Inggris (`pick_language`). `last_language` memuat bahasa yang dipakai pada panggilan terakhir.
    Bila GPU diminta tetapi pustaka CUDA tak ada (umum di Windows), pindah sekali ke CPU (int8) dan tetap di sana.
    Stempel waktu per kata dimatikan di v1.
    """

    def __init__(
        self,
        model: str = "large-v3-turbo",
        device: str = "auto",
        compute_type: str = "int8",
        language: str | None = None,
        *,
        model_factory: Callable[[str, str, str], Any] | None = None,
        speech_loader: Callable[[Path], Any] | None = None,
    ):
        self.model, self.device, self.compute_type, self.language = model, device, compute_type, language
        self._factory = model_factory
        self._speech_loader = speech_loader or _load_speech
        self._model: Any = None
        self.last_language: str | None = None

    def configure(self, model: str, device: str, compute_type: str) -> None:
        """Ganti model, perangkat, atau presisi (pilihan admin). Model baru dimuat pada pemakaian berikutnya, dan hanya bila ada yang berubah."""
        if (model, device, compute_type) != (self.model, self.device, self.compute_type):
            self.model, self.device, self.compute_type, self._model = model, device, compute_type, None

    def _build(self, device: str, compute_type: str) -> Any:
        if self._factory is not None:
            return self._factory(self.model, device, compute_type)
        try:
            from faster_whisper import WhisperModel
        except ImportError as e:
            raise RuntimeError(_NOT_INSTALLED) from e
        return WhisperModel(self.model, device=device, compute_type=compute_type)

    def _detect(self, wav: Path) -> str:
        speech = self._speech_loader(wav)
        window = WINDOW_S * SAMPLE_RATE
        if len(speech) == 0:
            return DEFAULT_LANGUAGE
        count = min(MAX_WINDOWS, -(-len(speech) // window))
        span = max(len(speech) - window, 0)
        starts = [round(span * i / (count - 1)) if count > 1 else 0 for i in range(count)]
        if self._model is None:
            self._model = self._build(self.device, self.compute_type)
        probs = [
            self._model.detect_language(audio=speech[s : s + window], vad_filter=False, language_detection_segments=1)[2] for s in starts
        ]
        return pick_language(probs)

    def _run(self, wav: Path, language: str | None) -> list[AsrSegment]:
        if self._model is None:
            self._model = self._build(self.device, self.compute_type)
        segments, info = self._model.transcribe(str(wav), language=language, vad_filter=True, word_timestamps=False)
        out: list[AsrSegment] = []
        for s in segments:  # generator lazy: transkripsi sebenarnya berjalan di sini
            end = min(s.end, info.duration)  # jendela 30 s Whisper: kalimat karangan di ujung sunyi bisa berakhir melewati berkas
            if s.text.strip() and end > s.start:
                out.append(AsrSegment(round(s.start, 2), round(end, 2), s.text.strip()))
        return out

    def transcribe(self, wav: Path, language: str | None) -> list[AsrSegment]:
        language = language or self.language
        try:
            language = language or self._detect(wav)
            segments = self._run(wav, language)
        except RuntimeError as e:
            if self.device == "cpu" or not any(h in str(e).lower() for h in _CUDA_HINTS):
                raise
            log.warning("GPU tak bisa dipakai (%s); beralih ke CPU (int8). Pasang pustaka CUDA 12 (cuBLAS, cuDNN 9) untuk GPU.", e)
            self.device, self.compute_type, self._model = "cpu", "int8", None
            language = language or self._detect(wav)  # sudah terdeteksi bila yang gagal tahap transkripsi
            segments = self._run(wav, language)
        self.last_language = language
        return segments
