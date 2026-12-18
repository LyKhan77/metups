from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy.orm import Session

from metups.api.deps import require_admin
from metups.config import get_settings
from metups.db.models import User
from metups.db.session import get_session
from metups.errors import InvalidInput, LLMError
from metups.i18n import parse_accept_language, translate_message
from metups.providers.base import LLMClient
from metups.providers.openai_compat import list_models
from metups.services import asr_settings as asr_svc
from metups.services import health as health_svc
from metups.services import settings as settings_svc
from metups.services import users as svc

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])

Email = Annotated[str, AfterValidator(svc.normalize_email)]
Password = Annotated[str, Field(min_length=svc.MIN_PASSWORD, max_length=200)]
Role = Literal["admin", "member"]


class UserCreate(BaseModel):
    email: Email
    name: Annotated[str, Field(min_length=1, max_length=120)]
    password: Password
    role: Role = "member"


class UserPatch(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    role: Role | None = None
    active: bool | None = None
    password: Password | None = None


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: str
    active: bool
    created_at: datetime
    has_voice: bool


def _out(db: Session, u: User) -> UserOut:
    return UserOut(
        id=u.id, email=u.email, name=u.name, role=u.role, active=u.active,
        created_at=u.created_at, has_voice=svc.has_voice(db, u.id),
    )


@router.get("/users")
def list_users(db: Session = Depends(get_session)) -> list[UserOut]:
    return [_out(db, u) for u in svc.list_users(db)]


@router.post("/users", status_code=201)
def create_user(body: UserCreate, db: Session = Depends(get_session)) -> UserOut:
    user = svc.create_user(db, body.email, body.name, body.password, body.role)
    db.commit()
    db.refresh(user)
    return _out(db, user)


@router.patch("/users/{user_id}")
def patch_user(user_id: int, body: UserPatch, db: Session = Depends(get_session)) -> UserOut:
    user = svc.update_user(db, svc.get_user(db, user_id), **body.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(user)
    return _out(db, user)


# --- pengaturan LLM ------------------------------------------------------------------------------


class LlmUpdate(BaseModel):
    base_url: str
    model: Annotated[str, Field(min_length=1, max_length=200)]
    api_key: str | None = None  # null = pertahankan, "" = hapus
    confirm_external: bool = False


class RetentionUpdate(BaseModel):
    audio_days: int | None  # wajib ada: null berarti simpan selamanya


class SettingsUpdate(BaseModel):
    llm: LlmUpdate | None = None
    retention: RetentionUpdate | None = None


def _settings_out(db: Session) -> dict:
    s = settings_svc.get_llm_settings(db)
    return {
        "llm": {"base_url": s.base_url, "model": s.model, "has_key": s.has_key, "is_local": s.is_local},  # kunci tak pernah dikembalikan
        "retention": {"audio_days": settings_svc.get_retention_days(db)},
        "providers_mode": get_settings().providers_mode,  # mode demo mengabaikan model di atas untuk transkrip, rekap, dan Comi
    }


@router.get("/settings")
def get_settings_(db: Session = Depends(get_session)) -> dict:
    return _settings_out(db)


@router.put("/settings")
def put_settings(body: SettingsUpdate, db: Session = Depends(get_session)) -> dict:
    if body.llm is None and body.retention is None:
        raise InvalidInput("Tidak ada pengaturan yang dikirim.")
    if body.llm is not None:
        llm = body.llm
        settings_svc.save_llm_settings(db, llm.base_url, llm.api_key, llm.model, llm.confirm_external)
    if body.retention is not None:
        settings_svc.save_retention_days(db, body.retention.audio_days)
    db.commit()
    return _settings_out(db)


def llm_client(db: Session = Depends(get_session)) -> LLMClient:
    return settings_svc.llm_or_unconfigured(db)


@router.get("/health")
def system_health(db: Session = Depends(get_session)) -> dict:
    return health_svc.health_report(db)


@router.post("/llm/test")
def test_llm(request: Request, client: LLMClient = Depends(llm_client)) -> dict:
    locale = parse_accept_language(request.headers.get("accept-language"))
    try:
        result = client.chat([{"role": "user", "content": "Balas dengan satu kata saja: ok"}])
    except LLMError as e:
        return {"ok": False, "detail": translate_message(e.message_id, e.params, locale)}
    return {"ok": True, "detail": translate_message("Terhubung. Model menjawab: {answer}", {"answer": result.content[:80]}, locale)}


class AsrChoice(BaseModel):
    model: str


@router.get("/asr")
def get_asr(db: Session = Depends(get_session)) -> dict:
    """Perangkat yang dilaporkan worker, katalog model dengan WER dan kecocokannya, rekomendasi, pilihan, dan status unduhan."""
    return asr_svc.view(db, get_settings(), cached=asr_svc.model_cached)


@router.put("/asr")
def put_asr(body: AsrChoice, db: Session = Depends(get_session)) -> dict:
    asr_svc.save_selection(db, body.model)
    db.commit()
    return asr_svc.view(db, get_settings(), cached=asr_svc.model_cached)


@router.post("/asr/download", status_code=202)
def download_asr_model(body: AsrChoice, db: Session = Depends(get_session)) -> dict:
    """Meminta worker mengunduh model (0,1 sampai 3 GB); status lewat GET /admin/asr."""
    state = asr_svc.request_download(db, body.model)
    db.commit()
    return {"download": state}


class ModelsRequest(BaseModel):
    base_url: str
    api_key: str | None = None  # null = kunci tersimpan, hanya bila alamatnya server yang sama


@router.post("/llm/models")
def list_llm_models(body: ModelsRequest, db: Session = Depends(get_session)) -> dict:
    """Daftar model dari server (alamat dan kunci boleh belum disimpan), agar admin memilih dari daftar, bukan menebak nama model."""
    base_url = body.base_url.strip()
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise InvalidInput("Alamat LLM harus berupa URL http:// atau https://.")
    key = settings_svc.key_for(db, base_url) if body.api_key is None else body.api_key
    return {"models": list_models(base_url, key or None)}
