import argparse
import getpass
import os
import sys
from pathlib import Path

from sqlalchemy.orm import Session

from metups.db.session import get_engine
from metups.errors import MetupsError
from metups.services.users import create_user


def _password() -> str:
    env = os.environ.get("ADMIN_PASSWORD")
    if env is not None:
        return env
    first = getpass.getpass("Kata sandi admin: ")
    if first != getpass.getpass("Ulangi kata sandi: "):
        raise ValueError("Kata sandi tidak sama.")
    return first


def _download_asr(db: Session, model: str | None, seed: Path | None = None) -> int:
    """Mengunduh model ke cache Hugging Face tempat perintah ini berjalan (di Docker: volume `appdata`, dibagi dengan worker)."""
    from metups.config import get_settings  # noqa: PLC0415
    from metups.services import asr_settings  # noqa: PLC0415
    from metups.services.asr_models import by_id  # noqa: PLC0415

    model = model or asr_settings.effective(db, get_settings())[0]
    try:
        spec = by_id(model)
    except KeyError:
        print(f"Model tidak dikenal: {model}", file=sys.stderr)
        return 2
    if asr_settings.model_cached(model):
        print(f"{model} sudah ada di cache; tidak diunduh ulang.")
        return 0
    print(f"Menyiapkan {model} (sekitar {spec.download_mb} MB; yang sudah ada di cache tidak diunduh ulang)...", flush=True)
    try:
        path = asr_settings.download_files(model, seed_dir=seed) if seed else asr_settings.download_files(model)
    except Exception as e:  # noqa: BLE001 - jaringan, disk penuh, atau repositori tak terjangkau
        print(f"Unduhan gagal: {e}", file=sys.stderr)
        return 1
    print(f"Selesai: {model} ada di {path}")
    return 0


def _recommend_asr(db: Session, *, apply: bool) -> int:
    """Jalankan di tempat transkripsi berjalan (di Docker: `docker compose exec worker python -m metups.cli recommend-asr`)."""
    from metups.config import get_settings
    from metups.services import asr_settings
    from metups.services.asr_models import recommend

    settings = get_settings()
    hw = asr_settings.report_from_this_process(db, settings)  # mendeteksi dan mencatat laporan perangkat
    _, _, pyannote = asr_settings.load_hardware(db)
    rec = recommend(hw, reserve_gpu_mb=asr_settings.PYANNOTE_GPU_MB if pyannote else 0, reserve_ram_mb=asr_settings.PYANNOTE_RAM_MB if pyannote else 0)
    from metups.setup_asr import render_recommendation  # noqa: PLC0415

    print(render_recommendation(hw, rec))
    if rec.recommended_id is None:
        db.commit()
        return 1
    if apply:
        asr_settings.save_selection(db, rec.recommended_id)
        print("Pilihan disimpan. Model diunduh dari Pengaturan, Transkripsi (atau otomatis saat rapat pertama diproses).")
    db.commit()
    return 0


def main(argv: list[str] | None = None, session: Session | None = None) -> int:
    parser = argparse.ArgumentParser(prog="metups.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    admin = sub.add_parser("create-admin", help="buat akun admin (sandi dari env ADMIN_PASSWORD atau prompt)")
    admin.add_argument("--email", required=True)
    admin.add_argument("--name", default="John Doe", help="nama tampilan admin (bawaan: John Doe)")
    dl = sub.add_parser("download-asr", help="unduh model transkripsi ke cache (bawaan: model yang berlaku sekarang)")
    dl.add_argument("--model")
    dl.add_argument("--seed", type=Path, help="cache Hugging Face lain (cache host) yang disalin lebih dulu bila memuat model ini")
    asr = sub.add_parser("recommend-asr", help="deteksi perangkat ini dan tampilkan model transkripsi yang cocok (--apply menyimpan pilihannya)")
    asr.add_argument("--apply", action="store_true", help="simpan laporan perangkat dan pilih model yang direkomendasikan")
    args = parser.parse_args(argv)

    own_session = session is None
    db = session or Session(get_engine())
    if args.command == "download-asr":
        try:
            return _download_asr(db, args.model, args.seed)
        finally:
            if own_session:
                db.close()
    if args.command == "recommend-asr":
        try:
            return _recommend_asr(db, apply=args.apply)
        finally:
            if own_session:
                db.close()
    try:
        user = create_user(db, args.email, args.name, _password(), role="admin")
        db.commit()
        print(f"Admin dibuat: {user.email}")
        return 0
    except (ValueError, MetupsError) as e:
        db.rollback()
        print(f"Gagal: {e}", file=sys.stderr)
        return 1
    finally:
        if own_session:
            db.close()


if __name__ == "__main__":
    sys.exit(main())
