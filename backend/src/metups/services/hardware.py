"""Perangkat tempat worker berjalan: CPU, RAM, dan GPU. Hanya worker yang tahu perangkat transkripsi, sehingga deteksi dijalankan di sana
(di Docker: apa yang diteruskan Docker ke kontainer, bukan seluruh mesin) dan hasilnya disimpan di basis data untuk dibaca API."""
import ctypes
import logging
import os
import shutil
import subprocess
import sys
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path

log = logging.getLogger(__name__)


@dataclass
class Gpu:
    name: str
    vram_total_mb: int
    vram_free_mb: int | None = None


@dataclass
class Hardware:
    cpu_count: int
    ram_total_mb: int
    ram_available_mb: int
    gpus: list[Gpu] = field(default_factory=list)
    cuda_usable: bool = False  # GPU terlihat DAN pustaka CUDA 12 (cuBLAS, cuDNN 9) bisa dimuat
    cuda_problem: str | None = None  # mengapa GPU yang terlihat tak bisa dipakai
    cpu_compute_types: list[str] = field(default_factory=list)
    cuda_compute_types: list[str] = field(default_factory=list)
    in_docker: bool = False

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Hardware":
        gpus = [Gpu(**g) for g in data.get("gpus", [])]
        return cls(**{**{k: v for k, v in data.items() if k != "gpus"}, "gpus": gpus})


# --- pembaca (dapat diganti pada tes) ---------------------------------------------------------------------

def _read(path: str) -> str | None:
    try:
        return Path(path).read_text(encoding="utf-8")
    except OSError:
        return None


def cpu_count(read: Callable[[str], str | None] = _read) -> int:
    """Jumlah CPU yang boleh dipakai proses ini: batas afinitas dan kuota cgroup (Docker `--cpus`), mana yang lebih kecil."""
    try:
        n = len(os.sched_getaffinity(0))  # type: ignore[attr-defined]
    except AttributeError:
        n = os.cpu_count() or 1
    quota = (read("/sys/fs/cgroup/cpu.max") or "").split()
    if len(quota) == 2 and quota[0] != "max":
        try:
            n = min(n, max(1, int(int(quota[0]) / int(quota[1]) + 0.5)))
        except (ValueError, ZeroDivisionError):
            pass
    return max(1, n)


def _meminfo(text: str | None) -> tuple[int, int] | None:
    if not text:
        return None
    values = {}
    for line in text.splitlines():
        key, _, rest = line.partition(":")
        parts = rest.split()
        if parts and parts[0].isdigit():
            values[key] = int(parts[0]) // 1024  # kB -> MB
    if "MemTotal" in values:
        return values["MemTotal"], values.get("MemAvailable", values.get("MemFree", 0))
    return None


def ram_mb(read: Callable[[str], str | None] = _read) -> tuple[int, int]:
    """(total, tersedia) dalam MB. Linux: /proc/meminfo dibatasi cgroup (`memory.max`); Windows: GlobalMemoryStatusEx; selain itu sysconf."""
    info = _meminfo(read("/proc/meminfo"))
    if info is not None:
        total, available = info
        limit = (read("/sys/fs/cgroup/memory.max") or "").strip()
        if limit.isdigit():
            capped = int(limit) // (1024 * 1024)
            used = int(((read("/sys/fs/cgroup/memory.current") or "0").strip() or "0")) // (1024 * 1024)
            if 0 < capped < total:
                total, available = capped, max(0, capped - used)
        return total, available
    if sys.platform == "win32":
        class Status(ctypes.Structure):
            _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong), ("avail", ctypes.c_ulonglong),
                        ("tpf", ctypes.c_ulonglong), ("apf", ctypes.c_ulonglong), ("tv", ctypes.c_ulonglong), ("av", ctypes.c_ulonglong), ("ave", ctypes.c_ulonglong)]

        s = Status()
        s.length = ctypes.sizeof(Status)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s)):  # type: ignore[attr-defined]
            return int(s.total // (1024 * 1024)), int(s.avail // (1024 * 1024))
    try:
        pages, size, free = os.sysconf("SC_PHYS_PAGES"), os.sysconf("SC_PAGE_SIZE"), os.sysconf("SC_AVPHYS_PAGES")
        return pages * size // (1024 * 1024), free * size // (1024 * 1024)
    except (ValueError, OSError, AttributeError):
        return 0, 0


def parse_nvidia_smi(output: str) -> list[Gpu]:
    """`nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits` -> daftar GPU."""
    gpus = []
    for line in output.strip().splitlines():
        parts = [p.strip() for p in line.rsplit(",", 2)]
        if len(parts) == 3 and parts[1].isdigit():
            gpus.append(Gpu(name=parts[0], vram_total_mb=int(parts[1]), vram_free_mb=int(parts[2]) if parts[2].isdigit() else None))
    return gpus


def _nvidia_smi() -> list[Gpu]:
    exe = shutil.which("nvidia-smi")
    if not exe:
        return []
    try:
        out = subprocess.run([exe, "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10, check=False)
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_nvidia_smi(out.stdout) if out.returncode == 0 else []


def _cuda_libs_loadable() -> bool:
    """Pustaka yang dibutuhkan CTranslate2 untuk CUDA 12: cuBLAS dan cuDNN 9 (nama berkas menurut sistem operasi)."""
    names = ("cublas64_12.dll", "cudnn64_9.dll") if sys.platform == "win32" else ("libcublas.so.12", "libcudnn.so.9")
    for name in names:
        try:
            ctypes.CDLL(name)
        except OSError:
            return False
    return True


def _torch_cuda() -> bool:
    try:
        import torch  # noqa: PLC0415 - opsional; membawa pustaka CUDA sendiri

        return bool(torch.cuda.is_available())
    except Exception:  # noqa: BLE001 - torch tak terpasang atau rusak
        return False


def _ctranslate2() -> tuple[int, list[str], list[str]]:
    """(jumlah perangkat CUDA yang dilihat CTranslate2, jenis komputasi CPU, jenis komputasi CUDA)."""
    try:
        import ctranslate2  # noqa: PLC0415 - bagian extra `asr`

        cpu = sorted(ctranslate2.get_supported_compute_types("cpu"))
        count = ctranslate2.get_cuda_device_count()
        cuda: list[str] = []
        if count:
            try:
                cuda = sorted(ctranslate2.get_supported_compute_types("cuda"))
            except Exception:  # noqa: BLE001 - pustaka CUDA tak termuat
                cuda = []
        return count, cpu, cuda
    except Exception:  # noqa: BLE001
        return 0, [], []


def in_docker(read: Callable[[str], str | None] = _read) -> bool:
    return Path("/.dockerenv").exists() or "docker" in (read("/proc/1/cgroup") or "") or "containerd" in (read("/proc/1/cgroup") or "")


def detect(
    *,
    smi: Callable[[], list[Gpu]] = _nvidia_smi,
    libs: Callable[[], bool] = _cuda_libs_loadable,
    torch_cuda: Callable[[], bool] = _torch_cuda,
    ct2: Callable[[], tuple[int, list[str], list[str]]] = _ctranslate2,
    read: Callable[[str], str | None] = _read,
) -> Hardware:
    total, available = ram_mb(read)
    devices, cpu_types, cuda_types = ct2()
    gpus = smi()
    if not gpus and devices:
        gpus = [Gpu(name=f"GPU CUDA {i}", vram_total_mb=0) for i in range(devices)]  # CTranslate2 melihatnya tetapi nvidia-smi tak ada
    usable = False
    problem = None
    if gpus:
        if devices and cuda_types:
            usable = True  # CTranslate2 sendiri sudah memuat pustaka CUDA-nya
        elif libs() or torch_cuda():
            usable = bool(devices) or bool(torch_cuda())
            problem = None if usable else "GPU terlihat, tetapi CTranslate2 (faster-whisper) belum memakai CUDA di lingkungan ini."
        else:
            problem = "GPU terlihat, tetapi pustaka CUDA 12 (cuBLAS, cuDNN 9) tidak ditemukan; pakai image GPU atau pasang pustakanya."
    return Hardware(
        cpu_count=cpu_count(read),
        ram_total_mb=total,
        ram_available_mb=available,
        gpus=gpus,
        cuda_usable=usable,
        cuda_problem=problem,
        cpu_compute_types=cpu_types,
        cuda_compute_types=cuda_types if usable else [],
        in_docker=in_docker(read),
    )
