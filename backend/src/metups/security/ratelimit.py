import time
from collections import defaultdict
from collections.abc import Callable


class LoginRateLimiter:
    """Batas percobaan login gagal per kunci (email+IP) dalam jendela waktu.

    shortcut: disimpan di memori per proses, jadi hanya benar untuk satu instance api; pakai tabel/Redis bila api diskalakan.
    """

    def __init__(self, max_failures: int = 5, window_s: float = 300, clock: Callable[[], float] = time.monotonic):
        self.max_failures, self.window_s, self._clock = max_failures, window_s, clock
        self._failures: dict[str, list[float]] = defaultdict(list)

    def _recent(self, key: str) -> list[float]:
        cutoff = self._clock() - self.window_s
        self._failures[key] = recent = [t for t in self._failures[key] if t > cutoff]
        return recent

    def blocked(self, key: str) -> bool:
        return len(self._recent(key)) >= self.max_failures

    def fail(self, key: str) -> None:
        self._recent(key).append(self._clock())

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)
