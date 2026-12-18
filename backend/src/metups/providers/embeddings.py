"""Embedding teks untuk pencarian transkrip (`segments.embedding`, dimensi `EMBED_DIM`)."""

import logging
import math
import re
import zlib

from metups.config import Settings
from metups.db.models import EMBED_DIM
from metups.providers.base import TextEmbedder

log = logging.getLogger(__name__)

_WORD = re.compile(r"\w+")
_warned = False


class HashingTextEmbedder:
    """Kantong kata ter-hash (tanpa model): tak punya makna semantik, hanya kemiripan kata. Dipakai mode demo dan tes agar jalur
    vektor tetap teruji tanpa unduhan model; pencarian sungguhan memakai `BgeM3Embedder`."""

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        out = []
        for text in texts:
            v = [0.0] * EMBED_DIM
            for word in _WORD.findall(text.lower()):
                h = zlib.crc32(word.encode())
                v[h % EMBED_DIM] += 1.0 if (h >> 16) & 1 else -1.0  # tanda acak: tabrakan saling menghapus, bukan menumpuk
            norm = math.sqrt(sum(x * x for x in v))
            out.append([x / norm for x in v] if norm else v)  # teks tanpa kata = vektor nol (tak diindeks)
        return out


class BgeM3Embedder:
    """bge-m3 di CPU lewat sentence-transformers (belum dijalankan di sini: butuh paket dan unduhan model ±2 GB)."""

    _shared: "BgeM3Embedder | None" = None

    def __init__(self) -> None:
        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as e:
            raise RuntimeError("Paket sentence-transformers belum terpasang, jadi embedding bge-m3 tidak tersedia.") from e
        self._model = SentenceTransformer("BAAI/bge-m3", device="cpu")

    @classmethod
    def shared(cls) -> "BgeM3Embedder":
        if cls._shared is None:
            cls._shared = cls()
        return cls._shared

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return self._model.encode(texts, batch_size=16, normalize_embeddings=True).tolist()


def get_text_embedder(settings: Settings) -> TextEmbedder | None:
    """Mode demo: hashing. Mode nyata: bge-m3, atau None bila belum terpasang (pencarian lalu hanya memakai kata kunci)."""
    global _warned
    if settings.providers_mode == "demo":
        return HashingTextEmbedder()
    try:
        return BgeM3Embedder.shared()
    except RuntimeError as e:
        if not _warned:
            log.warning("%s Pencarian transkrip memakai kata kunci saja.", e)
            _warned = True
        return None
