class MetupsError(Exception):
    """Dasar galat domain. Pesan ditulis dalam bahasa Indonesia yang jelas dan dikirim ke klien; bila bertanda `{param}`,
    nilainya diberikan sebagai argumen kata kunci (`Conflict("Potongan hilang: {missing}.", missing="2, 3")`) agar `metups.i18n`
    bisa menerjemahkannya. `str(galat)` tetap teks Indonesia yang sudah terisi."""

    def __init__(self, message: str = "", **params):
        super().__init__(message.format(**params) if params else message)
        self.message_id = message
        self.params = params


class NotFound(MetupsError):
    pass


class InvalidAudio(MetupsError):
    pass


class Forbidden(MetupsError):
    pass


class Conflict(MetupsError):
    pass


class Unauthenticated(MetupsError):
    pass


class TooManyRequests(MetupsError):
    pass


class InvalidInput(MetupsError):
    pass


class TooLarge(MetupsError):
    pass


class Gone(MetupsError):
    pass


class ServiceUnavailable(MetupsError):
    pass


class LLMError(MetupsError):
    """Jawaban LLM tak bisa dipakai atau permintaan ditolak (bukan masalah sementara)."""


class LLMUnavailable(LLMError):
    """Server LLM tak terjangkau, kehabisan waktu, atau sedang kewalahan (bisa dicoba lagi)."""


class LLMNotConfigured(LLMUnavailable):
    """Admin belum mengatur alamat dan model LLM; pesannya aman ditampilkan ke admin, bukan ke anggota."""
