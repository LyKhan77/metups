"""Pilihan model ASR oleh admin, laporan perangkat dari worker, dan unduhan model (S17).

Basis data memuat tiga kunci `app_settings`: `asr` (pilihan admin; mengalahkan env), `asr_hardware` (laporan worker), `asr_download` (permintaan
dan status unduhan). Worker menulis laporan dan mengerjakan unduhan; API hanya membaca dan membuat permintaan."""
import logging
import os
import shutil
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy.orm import Session

from metups.config import Settings
from metups.db.models import AppSetting
from metups.errors import Conflict, InvalidInput
from metups.services.asr_models import CATALOG, by_id, recommend
from metups.services.hardware import Hardware

log = logging.getLogger(__name__)

SELECTION_KEY = "asr"
HARDWARE_KEY = "asr_hardware"
DOWNLOAD_KEY = "asr_download"
ENV_SEEN_KEY = "asr_env"  # ASR_* dari lingkungan pada pemeriksaan terakhir, untuk mendeteksi .env yang diubah
# Memori yang disisihkan untuk pyannote yang tinggal di perangkat yang sama dengan Whisper (ukuran terukur: 3944 dari 4096 MiB bersama turbo int8).
PYANNOTE_GPU_MB = 800
PYANNOTE_RAM_MB = 1000


def _get(db: Session, key: str):
    row = db.get(AppSetting, key)
    return row.value if row else None


def _put(db: Session, key: str, value: dict) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value))
    else:
        row.value = value
    db.flush()


# --- laporan perangkat --------------------------------------------------------------------------------------

def record_hardware(db: Session, hw: Hardware, *, pyannote: bool, now: datetime | None = None) -> None:
    _put(db, HARDWARE_KEY, {"at": (now or datetime.now(UTC)).isoformat(), "pyannote": pyannote, "hardware": hw.to_dict()})


def load_hardware(db: Session) -> tuple[Hardware | None, str | None, bool]:
    value = _get(db, HARDWARE_KEY)
    if not value:
        return None, None, False
    return Hardware.from_dict(value["hardware"]), value["at"], bool(value.get("pyannote"))


# --- pilihan ------------------------------------------------------------------------------------------------

def get_selection(db: Session) -> dict | None:
    return _get(db, SELECTION_KEY)


def _recommendation(db: Session):
    hw, _, pyannote = load_hardware(db)
    if hw is None:
        return None
    return recommend(hw, reserve_gpu_mb=PYANNOTE_GPU_MB if pyannote else 0, reserve_ram_mb=PYANNOTE_RAM_MB if pyannote else 0)


def save_selection(db: Session, model_id: str) -> dict:
    """Menyimpan model pilihan beserta perangkat dan presisi terbaik untuk laporan perangkat terakhir. Model yang tak muat tetap boleh dipilih
    (pilihan manual), tetapi ditandai `fits: False` dan perangkatnya dibiarkan otomatis."""
    try:
        by_id(model_id)
    except KeyError:
        raise InvalidInput("Model transkripsi tidak dikenal.") from None
    rec = _recommendation(db)
    chosen = {"model": model_id, "device": "auto", "compute_type": "int8", "fits": None}
    if rec is not None:
        row = next(m for m in rec.models if m["id"] == model_id)
        if row["best"]:
            chosen.update(device=row["best"]["device"], compute_type=row["best"]["compute_type"], fits=True)
        else:
            chosen["fits"] = False
    _put(db, SELECTION_KEY, chosen)
    return chosen


def reconcile_env(db: Session, settings: Settings) -> bool:
    """Pilihan di .env yang diubah (skrip pemasangan lalu worker dibuat ulang) menimpa pilihan lama di layar: bila ASR_MODEL, ASR_DEVICE, atau
    ASR_COMPUTE_TYPE berbeda dari yang tercatat terakhir kali, pilihan layar dibuang. True bila pilihan layar dibuang."""
    env = {"model": settings.asr_model, "device": settings.asr_device, "compute_type": settings.asr_compute_type}
    seen = _get(db, ENV_SEEN_KEY)
    _put(db, ENV_SEEN_KEY, env)
    if seen is not None and seen != env:
        row = db.get(AppSetting, SELECTION_KEY)
        if row is not None:
            db.delete(row)
            db.flush()
            return True
    return False


def effective(db: Session, settings: Settings) -> tuple[str, str, str]:
    """(model, perangkat, presisi) yang dipakai worker: pilihan admin, atau nilai env bila belum memilih."""
    sel = get_selection(db)
    if sel:
        return sel["model"], sel["device"], sel["compute_type"]
    return settings.asr_model, settings.asr_device, settings.asr_compute_type


# --- cache model ----------------------------------------------------------------------------------------------

def model_cached(model_id: str) -> bool:
    try:
        from faster_whisper.utils import download_model  # noqa: PLC0415 - bagian extra `asr`

        download_model(model_id, local_files_only=True)
        return True
    except Exception:  # noqa: BLE001 - belum diunduh, atau paket ASR tak terpasang
        return False


def cache_mb(model_id: str) -> int | None:
    """Ukuran berkas model yang sudah ada di cache Hugging Face (termasuk unduhan yang belum selesai), untuk penunjuk kemajuan."""
    try:
        from faster_whisper.utils import _MODELS  # noqa: PLC0415
        from huggingface_hub import constants  # noqa: PLC0415

        folder = Path(constants.HF_HUB_CACHE) / ("models--" + _MODELS[model_id].replace("/", "--"))
        if not folder.exists():
            return 0
        return sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()) // (1024 * 1024)
    except Exception:  # noqa: BLE001
        return None


def seed_from(model_id: str, seed_dir: Path, cache_dir: Path | None = None) -> bool:
    """Menyalin folder model dari cache Hugging Face lain (cache host yang dipasang di kontainer) ke cache ini. True bila ada yang disalin."""
    from huggingface_hub import constants  # noqa: PLC0415

    folder = "models--" + by_id(model_id).repo.replace("/", "--")
    src = Path(seed_dir) / folder
    if not src.is_dir():
        return False
    # Tautan di snapshot diikuti dan disalin sebagai berkas biasa; blobs (dan sisa unduhan `.incomplete`) tak perlu ikut, jadi ruang tidak terpakai dua kali.
    shutil.copytree(src, Path(cache_dir or constants.HF_HUB_CACHE) / folder, dirs_exist_ok=True, ignore=shutil.ignore_patterns("blobs", "*.incomplete"))
    return True


def download_files(model_id: str, seed_dir: Path | None = None) -> str:
    """Model yang sudah ada di cache (atau baru disalin dari `seed_dir`) tidak diunduh lagi: pemeriksaan lokal dulu, jaringan hanya bila belum lengkap."""
    from faster_whisper.utils import download_model  # noqa: PLC0415

    if seed_dir is not None and not model_cached(model_id):
        seed_from(model_id, seed_dir)
    try:
        return download_model(model_id, local_files_only=True)
    except Exception:  # noqa: BLE001 - belum lengkap di cache: unduh yang kurang
        return download_model(model_id)


# --- unduhan ----------------------------------------------------------------------------------------------------

def download_state(db: Session) -> dict | None:
    return _get(db, DOWNLOAD_KEY)


def request_download(db: Session, model_id: str) -> dict:
    try:
        by_id(model_id)
    except KeyError:
        raise InvalidInput("Model transkripsi tidak dikenal.") from None
    state = download_state(db)
    if state and state["state"] in ("requested", "downloading"):
        raise Conflict("Unduhan model lain sedang berjalan; tunggu sampai selesai.")
    state = {"model": model_id, "state": "requested", "error": None}
    _put(db, DOWNLOAD_KEY, state)
    return state


def run_pending_download(db: Session, downloader: Callable[[str], str] = download_files) -> bool:
    """Dipanggil worker: mengerjakan permintaan unduhan yang menunggu. True bila ada yang dikerjakan."""
    state = download_state(db)
    if not state or state["state"] != "requested":
        return False
    model = state["model"]
    _put(db, DOWNLOAD_KEY, {"model": model, "state": "downloading", "error": None})
    db.commit()  # status "sedang mengunduh" harus terlihat admin selama unduhan berjalan
    try:
        downloader(model)
        result = {"model": model, "state": "done", "error": None}
    except Exception as e:  # noqa: BLE001 - jaringan, disk penuh, atau repositori tak terjangkau
        log.exception("Unduhan model %s gagal", model)
        result = {"model": model, "state": "failed", "error": str(e)[:300]}
    _put(db, DOWNLOAD_KEY, result)
    db.commit()
    return True


# --- tampilan untuk API ----------------------------------------------------------------------------------------------

def view(db: Session, settings: Settings, *, cached: Callable[[str], bool] = model_cached, cache_size: Callable[[str], int | None] = cache_mb) -> dict:
    hw, at, pyannote = load_hardware(db)
    rec = _recommendation(db)
    selected = get_selection(db)
    if rec is not None:
        models = [dict(m) for m in rec.models]
    else:  # worker belum melapor: katalog tanpa penilaian muat atau tidak
        models = [
            {"id": m.id, "params_m": m.params_m, "wer_id": m.wer_id, "wer_estimated": m.wer_estimated, "wer_en": m.wer_en, "source": m.source,
             "download_mb": m.download_mb, "options": [], "fits": None, "best": None, "recommended": False}
            for m in sorted(CATALOG, key=lambda m: (m.wer_id, m.params_m))
        ]
    for m in models:
        m["cached"] = cached(m["id"])
    model, device, compute = effective(db, settings)
    download = download_state(db)
    if download and download["state"] == "downloading":
        download = {**download, "progress_mb": cache_size(download["model"])}
    return {
        "hardware": hw.to_dict() if hw else None,
        "hardware_at": at,
        "pyannote": pyannote,
        "recommended": rec.recommended_id if rec else None,
        "gpu_note": rec.gpu_note if rec else None,
        "models": models,
        "selected": selected,
        "effective": {"model": model, "device": device, "compute_type": compute},
        "download": download,
        "needs_choice": hw is not None and selected is None,
        "providers_mode": settings.providers_mode,
        "in_docker_cpu_only": bool(hw and hw.in_docker and not hw.cuda_usable),
    }


def report_from_this_process(db: Session, settings: Settings) -> Hardware:
    """Deteksi di proses ini dan simpan (dipanggil worker saat mulai dan berkala; juga perintah CLI)."""
    from metups.providers import pyannote  # noqa: PLC0415
    from metups.services.hardware import detect  # noqa: PLC0415

    reconcile_env(db, settings)
    hw = detect()
    uses_pyannote = bool(settings.hf_token) and pyannote.available()
    record_hardware(db, hw, pyannote=uses_pyannote)
    return hw
