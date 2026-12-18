import logging
from dataclasses import dataclass

from metups.config import Settings
from metups.providers.base import ASRProvider, DiarizationProvider, LLMClient, SpeakerEmbedder, TextEmbedder


log = logging.getLogger(__name__)


@dataclass
class Providers:
    asr: ASRProvider
    diarizer: DiarizationProvider
    embedder: SpeakerEmbedder | None = None
    llm: LLMClient | None = None  # bila kosong, tahap memakai pengaturan LLM admin (basis data)
    text_embedder: TextEmbedder | None = None  # bila kosong, `get_text_embedder(settings)` memilih menurut mode


def build_providers(settings: Settings) -> Providers:
    if settings.providers_mode == "demo":
        from metups.providers.demo import DemoASR, DemoDiarizer, DemoEmbedder, DemoLLM

        return Providers(asr=DemoASR(), diarizer=DemoDiarizer(), embedder=DemoEmbedder(), llm=DemoLLM())
    # Whisper nyata. Pyannote (pemisah pembicara dan pengenal suara) hanya bila HF_TOKEN diisi dan paketnya terpasang; selain itu satu pembicara.
    from metups.providers import pyannote
    from metups.providers.diarization import SingleSpeakerDiarizer
    from metups.providers.whisper import FasterWhisperASR

    asr = FasterWhisperASR(settings.asr_model, settings.asr_device, settings.asr_compute_type, settings.asr_language or None)
    if settings.hf_token:
        if pyannote.available():
            return Providers(
                asr=asr,
                diarizer=pyannote.PyannoteDiarizer(settings.hf_token, settings.asr_device),
                embedder=pyannote.PyannoteEmbedder(settings.hf_token, settings.asr_device),
            )
        log.warning("HF_TOKEN diisi tetapi paket pyannote.audio belum terpasang (extra `pyannote`); pemisahan pembicara dan pengenal suara nonaktif.")
    return Providers(asr=asr, diarizer=SingleSpeakerDiarizer())


class LazyProviders:
    """Membangun penyedia saat pertama dipakai, sehingga kegagalannya menjadi galat tahap (job gagal dengan pesan jelas)
    dan bukan worker yang mati saat start; tahap convert tetap berjalan tanpa penyedia."""

    def __init__(self, settings: Settings):
        self._settings = settings
        self._built: Providers | None = None

    def _get(self) -> Providers:
        if self._built is None:
            self._built = build_providers(self._settings)
        return self._built

    @property
    def asr(self) -> ASRProvider:
        return self._get().asr

    @property
    def diarizer(self) -> DiarizationProvider:
        return self._get().diarizer

    @property
    def embedder(self) -> SpeakerEmbedder:
        built = self._get().embedder
        if built is None:
            raise RuntimeError("Pengenal suara belum tersedia: butuh pyannote (token Hugging Face) dan belum terpasang.")
        return built

    @property
    def llm(self) -> LLMClient | None:
        """LLM bawaan penyedia (hanya mode demo). None berarti: pakai pengaturan LLM admin."""
        try:
            return self._get().llm
        except RuntimeError:
            return None  # penyedia ASR nyata belum ada tidak boleh menghalangi rekap ulang
