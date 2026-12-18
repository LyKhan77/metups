from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://metups:metups@localhost:5433/metups"
    secret_key: str = Field(min_length=32)
    data_dir: Path = Path("./data")
    tz: str = "Asia/Jakarta"

    asr_model: str = "large-v3-turbo"
    asr_compute_type: str = "int8"
    asr_device: str = "auto"
    asr_language: str | None = None  # None atau kosong = deteksi otomatis antara "id" dan "en" (providers/whisper.py)
    # real = Whisper + pyannote (S4.2); demo = isi sintetis tanpa GPU, hanya untuk mencoba antarmuka
    providers_mode: Literal["real", "demo"] = "real"
    hf_token: str = ""
    embed_model: str = "BAAI/bge-m3"

    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""

    max_meeting_hours: int = 3
    max_upload_mb: int = 500
    comi_mode: Literal["tools", "fallback"] = "tools"

    # Awal, belum terbukti: dikalibrasi pada rekaman nyata (spike S5)
    voice_match_threshold: float = 0.55
    voice_match_margin: float = 0.05

    session_days: int = 7
    cookie_secure: bool = False  # true bila disajikan lewat HTTPS (Caddy)


@lru_cache
def get_settings() -> Settings:
    return Settings()
