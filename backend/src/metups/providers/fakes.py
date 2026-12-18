import json
from pathlib import Path

from metups.providers.base import AsrSegment, ChatResult, ToolCall, Turn


class FakeASR:
    """Penyedia ASR untuk tes: mengembalikan daftar yang diberikan dan mencatat bahasa yang diminta.
    Bahasa yang diminta kosong: seolah terdeteksi `detects`."""

    def __init__(self, segments: list[AsrSegment], detects: str = "id"):
        self.segments = segments
        self.detects = detects
        self.languages: list[str | None] = []
        self.last_language: str | None = None

    def transcribe(self, wav: Path, language: str | None) -> list[AsrSegment]:
        self.languages.append(language)
        self.last_language = language or self.detects
        return list(self.segments)


class FakeDiarizer:
    def __init__(self, turns: list[Turn]):
        self.turns = turns

    def diarize(self, wav: Path) -> list[Turn]:
        return list(self.turns)


class FakeEmbedder:
    """Embedder untuk tes: vektor menurut tabel (start, end) -> vektor; mencatat tiap pemanggilan."""

    def __init__(self, table: dict[tuple[float, float], list[float]]):
        self.table = table
        self.calls: list[tuple[float, float]] = []

    def embed(self, wav: Path, start_s: float, end_s: float) -> list[float]:
        self.calls.append((start_s, end_s))
        return list(self.table[(start_s, end_s)])


class FakeTextEmbedder:
    """Embedder teks untuk tes: vektor menurut tabel teks -> vektor; teks di luar tabel memakai vektor hashing. Mencatat tiap kelompok."""

    def __init__(self, table: dict[str, list[float]]):
        self.table = table
        self.calls: list[list[str]] = []

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        from metups.providers.embeddings import HashingTextEmbedder

        self.calls.append(list(texts))
        fallback = HashingTextEmbedder().embed_texts(texts)
        return [list(self.table[t]) if t in self.table else fallback[i] for i, t in enumerate(texts)]


class FakeLLM:
    """LLM untuk tes: membalas berurutan dari daftar (teks atau galat yang dilempar); balasan terakhir diulang bila habis."""

    def __init__(self, replies: list):
        self.replies = list(replies)
        self.requests: list[dict] = []

    @property
    def calls(self) -> int:
        return len(self.requests)

    def chat(self, messages, tools=None, json_mode=False, stream=False):
        self.requests.append({"messages": messages, "tools": tools, "json_mode": json_mode})
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        if isinstance(reply, Exception):
            raise reply
        if isinstance(reply, ChatResult):
            return reply
        return ChatResult(content=reply, tool_calls=[], finish_reason="stop", message={"role": "assistant", "content": reply})


def tool_reply(*calls: tuple[str, dict]) -> ChatResult:
    """Balasan LLM palsu yang meminta satu atau lebih alat: `tool_reply(("search_transcript", {"query": "kuota"}))`."""
    tool_calls = [ToolCall(id=f"call_{name}_{i}", name=name, arguments=args) for i, (name, args) in enumerate(calls)]
    message = {
        "role": "assistant",
        "content": None,
        "tool_calls": [{"id": c.id, "type": "function", "function": {"name": c.name, "arguments": json.dumps(c.arguments)}} for c in tool_calls],
    }
    return ChatResult(content="", tool_calls=tool_calls, finish_reason="tool_calls", message=message)
