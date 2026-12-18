"""Pemasangan model transkripsi dari host, tanpa Docker: mendeteksi perangkat sebenarnya, menampilkan rekomendasi, membiarkan pengguna memilih,
dan menulis ASR_MODEL, ASR_DEVICE, dan ASR_COMPUTE_TYPE ke `.env`. Dijalankan lewat `python scripts/setup-asr.py` (versi teks, hanya pustaka standar) dan, dengan `--json`, oleh antarmuka TUI `tools/setup-asr` (satu-satunya perekomendasi tetap di sini).

Untuk target Docker, perangkat yang dihitung adalah yang akan terlihat kontainer: CPU dan RAM mesin virtual Docker (bisa lebih kecil dari mesin),
dan GPU hanya bila Docker sungguh bisa menyerahkannya (diuji dengan `docker run --gpus all ... nvidia-smi`)."""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from metups.services.asr_models import Recommendation, by_id, recommend
from metups.services.hardware import Gpu, Hardware, detect, parse_nvidia_smi

PYANNOTE_GPU_MB = 800
PYANNOTE_RAM_MB = 1000
IMAGE_CANDIDATES = ("metups-backend:latest", "metups-backend-gpu:test")
GPU_COMPUTE_TYPES = ["float16", "int8_float16", "int8"]
_ENV_KEYS = ("ASR_MODEL", "ASR_DEVICE", "ASR_COMPUTE_TYPE")

Runner = Callable[[list[str]], tuple[int, str]]
Live = Callable[[list[str], Path], int]  # perintah panjang: keluarannya tampil langsung di terminal


def _run(cmd: list[str]) -> tuple[int, str]:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=120, check=False)
    except (OSError, subprocess.SubprocessError):
        return 127, ""
    return out.returncode, (out.stdout or "") + (out.stderr if out.returncode else "")


def _live(cmd: list[str], cwd: Path) -> int:
    try:
        return subprocess.run(cmd, cwd=cwd, check=False).returncode
    except OSError:
        return 127


# --- Docker ---------------------------------------------------------------------------------------------------

@dataclass
class DockerInfo:
    cpus: int
    mem_mb: int
    gpu_ok: bool | None  # True: GPU bisa diserahkan; False: tidak bisa; None: belum diuji (tak ada image lokal)
    gpus: list[Gpu] = field(default_factory=list)
    gpu_note: str | None = None
    gpu_code: str | None = None  # "no_image" | "error" (gpu_note berisi teks mentah Docker); antarmuka menyusun kalimatnya sendiri


def parse_docker_info(text: str) -> tuple[int, int] | None:
    parts = text.split()
    if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
        return int(parts[0]), int(parts[1]) // (1024 * 1024)
    return None


def probe_docker(run: Runner) -> DockerInfo | None:
    code, out = run(["docker", "info", "--format", "{{.NCPU}} {{.MemTotal}}"])
    info = parse_docker_info(out) if code == 0 else None
    if info is None:
        return None
    cpus, mem_mb = info
    image = next((i for i in IMAGE_CANDIDATES if run(["docker", "image", "inspect", i])[0] == 0), None)
    if image is None:
        return DockerInfo(cpus, mem_mb, None, [], "Belum ada image Metups di Docker, jadi GPU belum diuji. Jalankan `docker compose build`, lalu ulangi skrip ini.", "no_image")
    code, out = run(["docker", "run", "--rm", "--gpus", "all", "--pull", "never", "--entrypoint", "nvidia-smi", image, "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"])
    gpus = parse_nvidia_smi(out) if code == 0 else []
    if gpus:
        return DockerInfo(cpus, mem_mb, True, gpus, None)
    return DockerInfo(cpus, mem_mb, False, [], (out.strip().splitlines() or ["Docker belum bisa menyerahkan GPU."])[-1][:200], "error")


def docker_hardware(host: Hardware, d: DockerInfo) -> Hardware:
    """Perangkat dari sudut pandang kontainer: CPU dan RAM dibatasi mesin virtual Docker; GPU hanya bila terbukti bisa diserahkan."""
    usable = bool(d.gpu_ok and d.gpus)
    return Hardware(
        cpu_count=min(host.cpu_count, d.cpus),
        ram_total_mb=min(host.ram_total_mb, d.mem_mb) if host.ram_total_mb else d.mem_mb,
        ram_available_mb=min(host.ram_available_mb, d.mem_mb),
        gpus=d.gpus if usable else [],
        cuda_usable=usable,
        cuda_problem=None,
        cpu_compute_types=["float32", "int8"],
        cuda_compute_types=list(GPU_COMPUTE_TYPES) if usable else [],
        in_docker=True,
    )


# --- .env ---------------------------------------------------------------------------------------------------------

def update_env(text: str, values: dict[str, str]) -> str:
    """Mengganti baris `KEY=` yang ada dan menambahkan yang belum ada; baris lain (termasuk rahasia dan komentar) tak disentuh."""
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.split(nl) if text else []
    had_final_newline = bool(lines) and lines[-1] == ""
    if had_final_newline:
        lines.pop()
    pending = dict(values)
    for i, line in enumerate(lines):
        m = re.match(r"^([A-Z0-9_]+)=", line)
        if m and m.group(1) in pending:
            lines[i] = f"{m.group(1)}={pending.pop(m.group(1))}"
    lines += [f"{k}={v}" for k, v in pending.items()]
    return nl.join(lines) + nl


def read_env(path: Path) -> str:
    """Baca apa adanya (tanpa menerjemahkan akhir baris), supaya CRLF dan LF tetap seperti aslinya."""
    return path.read_bytes().decode("utf-8") if path.exists() else ""


def write_env(path: Path, values: dict[str, str]) -> None:
    """Tulis atomik: berkas sementara di folder yang sama lalu `os.replace`; gagal di tengah tak merusak .env asli (yang berisi rahasia)."""
    data = update_env(read_env(path), values).encode("utf-8")
    fd, tmp = tempfile.mkstemp(dir=path.resolve().parent, prefix=".env.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        if path.exists():
            os.chmod(tmp, path.stat().st_mode & 0o777)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _env_has_token(text: str) -> bool:
    return any(re.match(r"^HF_TOKEN=\S+", line) for line in text.splitlines())


# --- tampilan --------------------------------------------------------------------------------------------------------

def render_recommendation(hw: Hardware, rec: Recommendation) -> str:
    gpus = ", ".join(f"{g.name} ({g.vram_total_mb} MB)" for g in hw.gpus) or "tidak ada"
    lines = [f"Perangkat: {hw.cpu_count} CPU, RAM {hw.ram_total_mb} MB, GPU: {gpus}" + (" (di dalam Docker)" if hw.in_docker else "")]
    if rec.gpu_note:
        lines.append(f"Catatan GPU: {rec.gpu_note}")
    lines.append(f"    {'Model':<16}{'WER Indonesia':<15}{'Memori':<9}{'Perangkat':<18}Keterangan")
    for i, m in enumerate(rec.models, 1):
        o = m["best"] or m["options"][-1]
        wer = f"{m['wer_id']:g}%" + ("*" if m["wer_estimated"] else "")
        where = f"{o['device']} {o['compute_type']}" if m["fits"] else "-"
        note = "muat" if m["fits"] else (o["reason"] or "")
        lines.append(f"{i:>2}. {m['id']:<16}{wer:<15}{o['memory_mb']:<9}{where:<18}{note}")
    lines.append("* perkiraan dari pernyataan resmi OpenAI (angka WER Indonesia untuk model ini belum diterbitkan)")
    if rec.recommended_id is None:
        lines.append("Tidak ada model yang muat di perangkat ini.")
    else:
        lines.append(f"Direkomendasikan: {rec.recommended_id} ({rec.best['device']} {rec.best['compute_type']})")
    return "\n".join(lines)


def host_hf_cache() -> Path | None:
    """Cache Hugging Face di host (tempat model yang pernah diunduh, mis. dari uji native); None bila folder itu belum ada."""
    env = os.environ
    if env.get("HF_HUB_CACHE"):
        path = Path(env["HF_HUB_CACHE"])
    elif env.get("HF_HOME"):
        path = Path(env["HF_HOME"]) / "hub"
    else:
        path = Path.home() / ".cache" / "huggingface" / "hub"
    return path if path.is_dir() else None


def host_has_model(cache: Path | None, model_id: str) -> bool:
    """Model ada utuh di cache itu (berkas bobot `model.bin` sudah ada; unduhan setengah jalan tidak dihitung)."""
    if cache is None:
        return False
    folder = cache / ("models--" + by_id(model_id).repo.replace("/", "--")) / "snapshots"
    return folder.is_dir() and any(folder.glob("*/model.bin"))


def plan_for(model_id: str, row: dict, *, use_docker: bool, project: Path, seed: Path | None = None) -> dict:
    """Apa yang ditulis ke .env dan perintah yang menjalankannya untuk satu model; satu-satunya tempat susunan compose diketahui."""
    if row["best"]:
        device, compute, fits = row["best"]["device"], row["best"]["compute_type"], True
    else:
        device, compute, fits = "auto", "int8", False
    files = ["-f", "docker-compose.yml", "-f", "docker-compose.gpu.yml"] if use_docker and device == "cuda" else []
    compose = ["docker", "compose", *files]
    # Docker: cache host dipasang read-only dan disalin ke volume (bukan diunduh ulang). Native memakai cache host itu sendiri.
    mount = ["-v", f"{seed}:/seed:ro"] if seed else []
    download = (
        [*compose, "run", "--rm", "--no-deps", *mount, "worker", "python", "-m", "metups.cli", "download-asr", "--model", model_id, *(["--seed", "/seed"] if seed else [])]
        if use_docker
        else ["uv", "run", "--project", "backend", "--extra", "asr", "python", "-m", "metups.cli", "download-asr", "--model", model_id]
    )
    return {
        "fits": fits,
        "env": {"ASR_MODEL": model_id, "ASR_DEVICE": device, "ASR_COMPUTE_TYPE": compute},
        "build": [*compose, "build"] if use_docker else None,
        "download": download,
        "up": [*compose, "up", "-d", "--build"] if use_docker else None,
        "cwd": str(project),
    }


def analysis_doc(*, use_docker: bool, host: Hardware, docker: DockerInfo | None, hw: Hardware, rec: Recommendation, pyannote: bool, project: Path) -> dict:
    """Satu dokumen JSON untuk antarmuka TUI: kode dan angka saja (kalimat disusun antarmuka menurut bahasa pilihan pengguna)."""
    models = []
    cache = host_hf_cache()
    for m in rec.models:
        option = dict(m["best"] or m["options"][-1])
        option.pop("reason", None)
        cached = host_has_model(cache, m["id"])
        models.append(
            {
                "id": m["id"], "params_m": m["params_m"], "wer_id": m["wer_id"], "wer_estimated": m["wer_estimated"], "download_mb": m["download_mb"],
                "fits": m["fits"], "recommended": m["recommended"], "host_cached": cached, "option": option,
                "plan": plan_for(m["id"], m, use_docker=use_docker, project=project, seed=cache if use_docker and cached else None),
            }
        )
    return {
        "schema": 1,
        "target": "docker" if use_docker else "native",
        "pyannote": pyannote,
        "hardware": {k: getattr(hw, k) for k in ("cpu_count", "ram_total_mb", "ram_available_mb", "cuda_usable", "in_docker")} | {"gpus": [vars(g) for g in hw.gpus]},
        "host_gpus": [vars(g) for g in host.gpus],
        "docker": None
        if docker is None
        else {"cpus": docker.cpus, "mem_mb": docker.mem_mb, "gpu_ok": docker.gpu_ok, "gpu_code": docker.gpu_code, "gpu_raw": docker.gpu_note if docker.gpu_code == "error" else None},
        "recommended_id": rec.recommended_id,
        "models": models,
    }


# --- alur utama ------------------------------------------------------------------------------------------------------

def main(argv: list[str] | None = None, *, detect: Callable[[], Hardware] = detect, run: Runner = _run, ask: Callable[[str], str] = input, live: Live = _live) -> int:
    parser = argparse.ArgumentParser(prog="setup-asr", description="Pilih model transkripsi yang cocok dengan perangkat ini dan tulis ke .env.")
    parser.add_argument("--env", type=Path, default=Path(".env"), help="berkas .env yang diperbarui (bawaan: ./.env)")
    parser.add_argument("--target", choices=["auto", "docker", "native"], default="auto", help="tempat Metups dijalankan (auto: Docker bila terdeteksi)")
    parser.add_argument("--model", help="pilih model ini tanpa bertanya")
    parser.add_argument("--yes", action="store_true", help="terima rekomendasi tanpa bertanya")
    parser.add_argument("--no-write", action="store_true", help="hanya tampilkan, jangan menulis .env dan jangan membangun atau mengunduh")
    parser.add_argument("--build", action=argparse.BooleanOptionalAction, default=None, help="bangun image Docker sebelum mengunduh (bawaan: tanya)")
    parser.add_argument("--download", action=argparse.BooleanOptionalAction, default=None, help="unduh model sekarang (bawaan: tanya)")
    parser.add_argument("--json", action="store_true", help="cetak analisis perangkat sebagai satu dokumen JSON (kode dan angka) lalu selesai; dipakai antarmuka TUI")
    args = parser.parse_args(argv)
    say = (lambda *a, **k: None) if args.json else print

    env_text = read_env(args.env)
    pyannote = _env_has_token(env_text)  # token Hugging Face ada: pyannote ikut tinggal di perangkat yang sama

    host = detect()
    docker = probe_docker(run) if args.target in ("auto", "docker") else None
    use_docker = docker is not None
    if args.target == "docker" and docker is None:
        if args.json:
            print(json.dumps({"schema": 1, "error": "docker_unreachable"}))
        else:
            print("Docker tidak terjangkau; jalankan Docker lalu ulangi, atau pakai --target native.")
        return 1
    if use_docker:
        hw = docker_hardware(host, docker)
        say(f"Target: Docker ({docker.cpus} CPU dan {docker.mem_mb} MB RAM untuk mesin virtual Docker).")
        if docker.gpu_ok is False and host.gpus:
            say(f"GPU terdeteksi di host ({host.gpus[0].name}), tetapi Docker belum bisa memakai GPU: {docker.gpu_note}")
        elif docker.gpu_ok is None and host.gpus:
            say(f"GPU terdeteksi di host ({host.gpus[0].name}). {docker.gpu_note}")
    else:
        hw = host
        say("Target: langsung di host (tanpa Docker).")

    rec = recommend(hw, reserve_gpu_mb=PYANNOTE_GPU_MB if pyannote else 0, reserve_ram_mb=PYANNOTE_RAM_MB if pyannote else 0)
    project = args.env.resolve().parent  # compose membaca .env di folder proyek
    if args.json:
        print(json.dumps(analysis_doc(use_docker=use_docker, host=host, docker=docker, hw=hw, rec=rec, pyannote=pyannote, project=project)))
        return 0
    print(render_recommendation(hw, rec))

    chosen = args.model
    if chosen is None:
        if rec.recommended_id is None:
            return 1
        if args.yes:
            chosen = rec.recommended_id
        else:
            reply = ask(f"Pilih model (nomor atau nama; Enter = {rec.recommended_id}): ").strip()
            chosen = rec.recommended_id if not reply else (rec.models[int(reply) - 1]["id"] if reply.isdigit() and 1 <= int(reply) <= len(rec.models) else reply)
    try:
        by_id(chosen)
    except KeyError:
        print(f"Model tidak dikenal: {chosen}")
        return 2
    row = next(m for m in rec.models if m["id"] == chosen)
    cache = host_hf_cache()
    plan = plan_for(chosen, row, use_docker=use_docker, project=project, seed=cache if use_docker and host_has_model(cache, chosen) else None)
    if not plan["fits"]:
        print(f"Peringatan: {chosen} diperkirakan tidak muat di perangkat ini; transkripsi bisa gagal atau sangat lambat.")
        if not args.yes and args.model is None and ask("Tetap pakai model ini? [y/N]: ").strip().lower() not in ("y", "ya", "yes"):
            return 1
    device, compute = plan["env"]["ASR_DEVICE"], plan["env"]["ASR_COMPUTE_TYPE"]

    if args.no_write:
        print(f"(--no-write) ASR_MODEL={chosen} ASR_DEVICE={device} ASR_COMPUTE_TYPE={compute}")
    else:
        write_env(args.env, {"ASR_MODEL": chosen, "ASR_DEVICE": device, "ASR_COMPUTE_TYPE": compute})
        print(f"Ditulis ke {args.env}: ASR_MODEL={chosen}, ASR_DEVICE={device}, ASR_COMPUTE_TYPE={compute}")
    build_cmd, download_cmd, up_cmd = plan["build"], plan["download"], plan["up"]

    def wants(flag: bool | None, question: str) -> bool:
        if flag is not None:
            return flag
        return True if args.yes else ask(question).strip().lower() in ("", "y", "ya", "yes")

    if not args.no_write:
        if use_docker and wants(args.build, "Bangun image Docker sekarang (diperlukan untuk mengunduh model; beberapa menit)? [Y/n]: "):
            print(f"\n> {' '.join(build_cmd)}")
            if live(build_cmd, project) != 0:
                print(f"Build gagal. Pilihan model sudah tersimpan; ulangi dengan: {' '.join(build_cmd)}")
                return 1
        if wants(args.download, f"Unduh model {chosen} sekarang (sekitar {by_id(chosen).download_mb} MB)? [Y/n]: "):
            if not use_docker and shutil.which("uv") is None:
                print(f"\nPasang uv, atau unduh sendiri dengan: {' '.join(download_cmd)}")
            else:
                print(f"\n> {' '.join(download_cmd)}")
                if live(download_cmd, project) != 0:
                    print(f"Unduhan gagal. Ulangi dengan: {' '.join(download_cmd)}")
                    return 1
    print("\nLangkah berikutnya:")
    if use_docker:
        print(f"  {' '.join(up_cmd)}")
    else:
        print("  uv run --extra asr python -m metups.worker  (dan API serta web, lihat docs/DEPLOY.md)")
    print("Model yang belum diunduh diunduh saat rapat pertama diproses, atau lewat tombol Unduh di Pengaturan, Transkripsi.")
    print("Mengganti model nanti: ulangi skrip ini lalu `docker compose up -d`, atau pilih di Pengaturan, Transkripsi (tanpa restart).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
