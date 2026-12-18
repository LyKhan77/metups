import time
from collections.abc import Callable


class LoginRateLimiter:
    """Batas percobaan login gagal per kunci (email+IP) dalam jendela waktu.

    shortcut: disimpan di memori per proses, jadi hanya benar untuk satu instance api; pakai tabel/Redis bila api diskalakan.
    Kunci hanya ada selama ada kegagalan di dalam jendela; memeriksa kunci tak dikenal tak mencatat apa pun, dan `fail` menyapu
    kunci yang sudah kedaluwarsa, sehingga email acak dari penyerang tanpa login tak menumpuk di memori.
    """

    def __init__(self, max_failures: int = 5, window_s: float = 300, clock: Callable[[], float] = time.monotonic):
        self.max_failures, self.window_s, self._clock = max_failures, window_s, clock
        self._failures: dict[str, list[float]] = {}
        self._swept_at = clock()

    def __len__(self) -> int:
        return len(self._failures)

    def _recent(self, key: str) -> list[float]:
        cutoff = self._clock() - self.window_s
        recent = [t for t in self._failures.get(key, ()) if t > cutoff]
        if recent:
            self._failures[key] = recent
        else:
            self._failures.pop(key, None)
        return recent

    def _sweep(self) -> None:
        """Sekali per jendela, agar banjir kegagalan tak membuat tiap permintaan menelusuri semua kunci."""
        now = self._clock()
        if now - self._swept_at < self.window_s:
            return
        self._swept_at, cutoff = now, now - self.window_s
        for key in [k for k, times in self._failures.items() if times[-1] <= cutoff]:
            del self._failures[key]

    def blocked(self, key: str) -> bool:
        return len(self._recent(key)) >= self.max_failures

    def fail(self, key: str) -> None:
        self._sweep()
        self._failures[key] = [*self._recent(key), self._clock()]

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)
