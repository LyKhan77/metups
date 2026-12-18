import json
import re
import uuid
from collections.abc import Iterator
from urllib.parse import urlparse

import httpx

from metups import __version__
from metups.providers.base import ChatDelta, ChatResult, LLMError, LLMUnavailable, ToolCall

_THINK_BLOCK = re.compile(r"<think>.*?</think>", re.DOTALL)


def strip_think(text: str) -> str:
    """Membuang blok <think>...</think> (juga bila hanya penutupnya yang muncul, seperti pada beberapa templat Qwen)."""
    text = _THINK_BLOCK.sub("", text)
    if "</think>" in text:
        text = text.rsplit("</think>", 1)[1]
    return text.strip()


class _ThinkFilter:
    """Memisahkan teks <think> dari jawaban pada aliran. shortcut: tag diasumsikan tidak terbelah antar potongan."""

    def __init__(self) -> None:
        self.inside = False

    def feed(self, text: str) -> tuple[str, str]:
        visible, thought = [], []
        while text:
            marker = "</think>" if self.inside else "<think>"
            before, found, text = text.partition(marker)
            (thought if self.inside else visible).append(before)
            if found:
                self.inside = not self.inside
        return "".join(visible), "".join(thought)


class OpenAICompatClient:
    """Klien tipis untuk endpoint `/chat/completions` yang kompatibel dengan OpenAI (llama.cpp, vLLM, Ollama, OpenAI)."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        timeout_s: float = 120,
        temperature: float = 0.2,
        transport: httpx.BaseTransport | None = None,
    ):
        self.base_url = base_url.rstrip("/")
        self.api_key, self.model, self.timeout_s, self.temperature = api_key, model, timeout_s, temperature
        self._transport = transport
        self._host = urlparse(self.base_url).netloc or self.base_url
        self._session = str(uuid.uuid4())  # dipakai OpenCode: model Go menolak permintaan tanpa id sesi

    # --- umum ---
    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=self.timeout_s, transport=self._transport)

    def _headers(self) -> dict[str, str]:
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        if self._host.lower().endswith("opencode.ai"):
            headers["x-opencode-session"] = self._session
            headers["User-Agent"] = f"Metups/{__version__}"  # OpenCode meminta klien lain memperkenalkan diri
        return headers

    def _scrub(self, text: str) -> str:
        return text.replace(self.api_key, "***") if self.api_key else text

    def _payload(self, messages: list[dict], tools: list[dict] | None, json_mode: bool, stream: bool) -> dict:
        payload: dict = {"model": self.model, "messages": messages, "temperature": self.temperature}
        if tools:
            payload["tools"] = tools
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        if stream:
            payload["stream"] = True
        return payload

    def _check(self, status: int, body: str) -> None:
        if status == 429 or status >= 500:
            raise LLMUnavailable("Server LLM ({host}) menjawab {status}. Coba lagi sebentar lagi.", host=self._host, status=status)
        if status >= 400:
            raise LLMError("Permintaan ke LLM ditolak ({status}): {body}", status=status, body=self._scrub(body)[:200])

    def _unavailable(self, e: httpx.HTTPError) -> LLMUnavailable:
        if isinstance(e, httpx.TimeoutException):
            return LLMUnavailable("Server LLM ({host}) tidak menjawab dalam {seconds:g} detik.", host=self._host, seconds=self.timeout_s)
        return LLMUnavailable("Server LLM tidak terjangkau ({host}). Periksa alamat dan apakah servernya menyala.", host=self._host)

    # --- API ---
    def chat(
        self, messages: list[dict], tools: list[dict] | None = None, json_mode: bool = False, stream: bool = False
    ) -> ChatResult | Iterator[ChatDelta]:
        payload = self._payload(messages, tools, json_mode, stream)
        return self._stream(payload) if stream else self._complete(payload)

    def _complete(self, payload: dict) -> ChatResult:
        try:
            with self._client() as http:
                r = http.post(f"{self.base_url}/chat/completions", json=payload, headers=self._headers())
        except httpx.HTTPError as e:
            raise self._unavailable(e) from e
        self._check(r.status_code, r.text)
        try:
            choice = r.json()["choices"][0]
            message = choice["message"]
        except (ValueError, KeyError, IndexError, TypeError) as e:
            raise LLMError("Jawaban LLM tidak sesuai format yang diharapkan.") from e

        calls: list[ToolCall] = []
        for raw in message.get("tool_calls") or []:
            try:
                args = json.loads(raw["function"].get("arguments") or "{}")
                calls.append(ToolCall(id=raw.get("id", ""), name=raw["function"]["name"], arguments=args))
            except (ValueError, KeyError, TypeError) as e:
                raise LLMError("LLM mengirim pemanggilan alat dengan argumen yang rusak.") from e
        kept = {k: v for k, v in message.items() if k != "reasoning_content"}
        return ChatResult(
            content=strip_think(message.get("content") or ""),
            tool_calls=calls,
            finish_reason=choice.get("finish_reason"),
            reasoning=message.get("reasoning_content") or "",
            message=kept,
        )

    def _stream(self, payload: dict) -> Iterator[ChatDelta]:
        think = _ThinkFilter()
        try:
            with self._client() as http, http.stream("POST", f"{self.base_url}/chat/completions", json=payload, headers=self._headers()) as r:
                if r.status_code >= 400:
                    r.read()
                    self._check(r.status_code, r.text)
                for line in r.iter_lines():
                    if not line.startswith("data:"):
                        continue  # baris kosong atau komentar keep-alive
                    data = line[5:].strip()
                    if data == "[DONE]":
                        return
                    try:
                        choices = json.loads(data)["choices"]
                        choice = choices[0] if choices else None
                    except (ValueError, KeyError, IndexError, TypeError) as e:
                        raise LLMError("Aliran jawaban LLM tidak sesuai format.") from e
                    if choice is None:
                        continue  # potongan penutup berisi hanya `usage` (choices kosong), lazim pada server OpenAI-compatible
                    delta = choice.get("delta") or {}
                    visible, thought = think.feed(delta.get("content") or "")
                    reasoning = (delta.get("reasoning_content") or "") + thought
                    if visible or reasoning or choice.get("finish_reason"):
                        yield ChatDelta(content=visible, reasoning=reasoning, finish_reason=choice.get("finish_reason"))
        except httpx.HTTPError as e:
            raise self._unavailable(e) from e


MAX_MODELS = 1000  # OpenRouter menyajikan beberapa ratus; batas ini menjaga jawaban API dan datalist tetap kecil


def list_models(base_url: str, api_key: str | None, *, transport: httpx.BaseTransport | None = None, timeout_s: float = 15.0) -> list[str]:
    """Id model dari `GET {base_url}/models` (format OpenAI: `{"data": [{"id": ...}]}`), terurut dan tanpa duplikat. Awalan `models/` milik Gemini
    dibuang karena permintaan chat memakai nama tanpa awalan. Galat sama seperti panggilan chat: kunci tak pernah ikut pesan."""
    client = OpenAICompatClient(base_url, api_key or "", "", timeout_s=timeout_s, transport=transport)
    try:
        with client._client() as http:
            r = http.get(f"{client.base_url}/models", headers=client._headers())
    except httpx.HTTPError as e:
        raise client._unavailable(e) from e
    client._check(r.status_code, r.text)
    try:
        ids = {str(m["id"]).removeprefix("models/") for m in r.json()["data"] if isinstance(m, dict) and m.get("id")}
    except (ValueError, KeyError, TypeError) as e:
        raise LLMError("Daftar model dari server kosong atau tidak sesuai format.") from e
    if not ids:
        raise LLMError("Daftar model dari server kosong atau tidak sesuai format.")
    return sorted(ids)[:MAX_MODELS]
