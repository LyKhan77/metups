from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol


@dataclass(frozen=True)
class AsrSegment:
    start_s: float
    end_s: float
    text: str


@dataclass(frozen=True)
class Turn:
    start_s: float
    end_s: float
    speaker: str  # id opak dari penyedia, mis. "SPEAKER_00"


class ASRProvider(Protocol):
    def transcribe(self, wav: Path, language: str | None) -> list[AsrSegment]: ...


class DiarizationProvider(Protocol):
    def diarize(self, wav: Path) -> list[Turn]: ...


class SpeakerEmbedder(Protocol):
    def embed(self, wav: Path, start_s: float, end_s: float) -> list[float]: ...


class TextEmbedder(Protocol):
    """Vektor teks untuk pencarian transkrip; dimensi harus `EMBED_DIM` (skema `segments.embedding`), vektor satuan."""

    def embed_texts(self, texts: list[str]) -> list[list[float]]: ...


from metups.errors import LLMError, LLMUnavailable  # noqa: E402,F401  (dire-ekspor agar penyedia LLM mengimpor dari satu tempat)


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict


@dataclass(frozen=True)
class ChatResult:
    content: str
    tool_calls: list[ToolCall]
    finish_reason: str | None
    reasoning: str = ""
    message: dict = field(default_factory=dict)  # pesan asisten mentah, untuk dikirim kembali pada giliran berikutnya


@dataclass(frozen=True)
class ChatDelta:
    content: str = ""
    reasoning: str = ""
    finish_reason: str | None = None


class LLMClient(Protocol):
    def chat(
        self, messages: list[dict], tools: list[dict] | None = None, json_mode: bool = False, stream: bool = False
    ) -> "ChatResult | Iterator[ChatDelta]": ...
