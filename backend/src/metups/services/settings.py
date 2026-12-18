import base64
import ipaddress
from dataclasses import dataclass
from urllib.parse import urlparse

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy.orm import Session

from metups.config import get_settings
from metups.db.models import AppSetting
from metups.errors import Conflict, InvalidInput, LLMNotConfigured
from metups.providers.base import LLMClient
from metups.providers.openai_compat import OpenAICompatClient

LLM_KEY = "llm"
RETENTION_KEY = "retention"
DEFAULT_AUDIO_DAYS = 90
MAX_AUDIO_DAYS = 3650


@dataclass(frozen=True)
class LlmSettings:
    base_url: str
    model: str
    has_key: bool
    is_local: bool


def is_local_url(url: str) -> bool:
    """Alamat yang tidak keluar dari jaringan lokal: loopback, RFC1918/link-local, `.local`, `.internal`, atau nama tanpa titik
    (mis. nama layanan Docker). Selain itu dianggap eksternal, termasuk domain publik yang mungkin menuju server sendiri."""
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or not host:
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return host == "localhost" or host.endswith((".local", ".internal")) or "." not in host
    return ip.is_loopback or ip.is_private or ip.is_link_local


def _fernet() -> Fernet:
    secret = get_settings().secret_key.encode()
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"metups-llm-api-key").derive(secret)
    return Fernet(base64.urlsafe_b64encode(key))


def _row(db: Session) -> dict | None:
    row = db.get(AppSetting, LLM_KEY)
    return dict(row.value) if row else None


def get_llm_settings(db: Session) -> LlmSettings:
    """Nilai di basis data menang; sebelum admin menyimpan, nilai awal berasal dari env `LLM_*`."""
    row = _row(db)
    env = get_settings()
    base_url = row["base_url"] if row else env.llm_base_url
    model = row["model"] if row else env.llm_model
    has_key = bool(row["api_key_enc"]) if row else bool(env.llm_api_key)
    return LlmSettings(base_url=base_url, model=model, has_key=has_key, is_local=is_local_url(base_url))


def key_for(db: Session, base_url: str) -> str | None:
    """Kunci tersimpan hanya berlaku untuk server (host) tempat ia disimpan: berpindah penyedia tanpa mengisi kunci baru tak boleh
    mengirim kunci penyedia lama ke penyedia baru."""
    saved = urlparse(get_llm_settings(db).base_url).netloc.lower()
    return decrypt_key(db) if saved and saved == urlparse(base_url.strip()).netloc.lower() else None


def decrypt_key(db: Session) -> str | None:
    row = _row(db)
    if row is None:
        return get_settings().llm_api_key or None
    if not row["api_key_enc"]:
        return None
    try:
        return _fernet().decrypt(row["api_key_enc"].encode()).decode()
    except InvalidToken as e:
        raise InvalidInput(
            "Kunci API yang tersimpan tidak bisa dibuka karena SECRET_KEY berubah. Masukkan kunci API lagi di Pengaturan."
        ) from e


def save_llm_settings(db: Session, base_url: str, api_key: str | None, model: str, confirm_external: bool) -> None:
    """`api_key` None = pertahankan kunci yang ada; "" = hapus; selain itu = ganti. Alamat eksternal butuh konfirmasi eksplisit."""
    base_url, model = base_url.strip(), model.strip()
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise InvalidInput("Alamat LLM harus berupa URL http:// atau https://.")
    if not model:
        raise InvalidInput("Nama model wajib diisi.")
    if not is_local_url(base_url) and not confirm_external:
        raise Conflict("Alamat ini di luar jaringan lokal: transkrip rapat akan dikirim ke server tersebut. Konfirmasi untuk melanjutkan.")

    key = key_for(db, base_url) if api_key is None else api_key
    value = {"base_url": base_url, "model": model, "api_key_enc": _fernet().encrypt(key.encode()).decode() if key else ""}
    row = db.get(AppSetting, LLM_KEY)
    if row is None:
        db.add(AppSetting(key=LLM_KEY, value=value))
    else:
        row.value = value
    db.flush()


def get_llm_client(db: Session) -> OpenAICompatClient:
    s = get_llm_settings(db)
    if not s.base_url or not s.model:
        raise InvalidInput("LLM belum dikonfigurasi. Atur alamat, model, dan kunci di Pengaturan.")
    return OpenAICompatClient(s.base_url, decrypt_key(db) or "", s.model)


class UnconfiguredLLM:
    """Pengganti klien saat LLM belum diatur: tiap panggilan gagal dengan kalimat yang jelas (uji koneksi dan chat memakainya)."""

    def __init__(self, message: str):
        self.message = message

    def chat(self, *args, **kwargs):
        raise LLMNotConfigured(self.message)


def llm_or_unconfigured(db: Session) -> LLMClient:
    try:
        return get_llm_client(db)
    except InvalidInput as e:
        return UnconfiguredLLM(str(e))


def get_retention_days(db: Session) -> int | None:
    """Hari penyimpanan audio asli (0 = hapus begitu transkrip jadi; None = simpan selamanya). Belum diatur = 90."""
    row = db.get(AppSetting, RETENTION_KEY)
    return DEFAULT_AUDIO_DAYS if row is None else row.value.get("audio_days")


def save_retention_days(db: Session, days: int | None) -> None:
    if days is not None and (isinstance(days, bool) or not isinstance(days, int) or not 0 <= days <= MAX_AUDIO_DAYS):
        raise InvalidInput("Batas retensi audio harus 0 sampai {max} hari, atau kosong untuk menyimpan selamanya.", max=MAX_AUDIO_DAYS)
    row = db.get(AppSetting, RETENTION_KEY)
    if row is None:
        db.add(AppSetting(key=RETENTION_KEY, value={"audio_days": days}))
    else:
        row.value = {"audio_days": days}
    db.flush()
