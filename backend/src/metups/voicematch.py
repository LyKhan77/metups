"""Pencocokan suara murni (hanya numpy): tanpa akses basis data, aman diimpor dari mana pun."""
import math

import numpy as np


def _unit(vector: list[float]) -> np.ndarray | None:
    a = np.asarray(vector, dtype=float)
    n = float(np.linalg.norm(a))
    return None if not math.isfinite(n) or n == 0 else a / n


def best_match(
    emb: list[float], candidates: dict[int, list[float]], threshold: float = 0.55, margin: float = 0.05
) -> tuple[int, float] | None:
    """Kandidat terbaik menurut kosinus beserta skornya, atau None. Cocok hanya bila skor >= ambang dan selisihnya dengan
    kandidat kedua >= margin. Kandidat berdimensi lain atau berukuran nol dilewati."""
    e = _unit(emb)
    if e is None:
        return None
    scored: list[tuple[float, int]] = []
    for user_id, vec in candidates.items():
        if len(vec) != len(emb):
            continue
        u = _unit(vec)
        if u is not None:
            scored.append((float(e @ u), user_id))
    if not scored:
        return None
    scored.sort(reverse=True)
    top_score, top_user = scored[0]
    if top_score < threshold or (len(scored) > 1 and top_score - scored[1][0] < margin):
        return None
    return top_user, top_score


def match_cluster(emb: list[float], candidates: dict[int, list[float]], threshold: float = 0.55, margin: float = 0.05) -> int | None:
    found = best_match(emb, candidates, threshold, margin)
    return found[0] if found else None


def mean_unit(vectors: list[list[float]]) -> list[float] | None:
    """Rata-rata vektor-vektor yang dinormalisasi satu per satu (panjang vektor tak memberi bobot), lalu dinormalisasi."""
    units = [u for v in vectors if (u := _unit(v)) is not None]
    if not units or len({u.size for u in units}) != 1:
        return None
    mean = np.mean(units, axis=0)
    n = float(np.linalg.norm(mean))
    return None if n == 0 else (mean / n).tolist()
