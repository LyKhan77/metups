from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from metups.api.deps import current_user
from metups.db.models import User
from metups.db.session import get_session
from metups.services.settings import get_llm_settings

router = APIRouter()


@router.get("/privacy")
def privacy(db: Session = Depends(get_session), _: User = Depends(current_user)) -> dict:
    """Catatan privasi untuk semua pengguna: apakah teks rapat dikirim ke luar jaringan lokal. Tanpa alamat server."""
    s = get_llm_settings(db)
    return {"llm_is_local": s.is_local if s.base_url else True}  # belum dikonfigurasi: tak ada yang dikirim
