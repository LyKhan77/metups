"""Katalog model Whisper dan rekomendasi menurut perangkat. Angka dan asal-usulnya: docs/spikes/ASR_MODELS.md."""
from dataclasses import dataclass

from metups.services.hardware import Hardware

# Faktor ruang sisa: memori yang direncanakan terpakai paling banyak 85 persen (GPU) atau 70 persen (RAM) dari yang ada.
GPU_BUDGET = 0.85
RAM_BUDGET = 0.70
# Beban tetap di luar bobot model (aktivasi, beam 5, pustaka); dikalibrasi pada dua pengukuran terbit (README faster-whisper).
OVERHEAD_MB = {"cuda": 1400, "cpu": 1200}
BYTES_PER_WEIGHT = {"float16": 2, "int8_float16": 1, "int8": 1, "float32": 4}
# Kecepatan CPU: faktor waktu-nyata (waktu proses dibagi durasi audio) = RTF_CONSTANT x biaya relatif terhadap small / jumlah utas.
# Satu titik ukur sendiri (Docker, 12 utas, small int8: 29 detik untuk 117 detik audio, jadi 0,25); sengaja pesimis (README faster-whisper
# mencatat 0,13 pada 8 utas i7-12700K). Batas "sanggup": tidak lebih lambat dari durasi rapat (<= 1,0).
RTF_CONSTANT = 3.0
MAX_RTF = 1.0
SMALL_PARAMS_M = 244


@dataclass(frozen=True)
class AsrModel:
    id: str
    params_m: int
    size_rank: int  # urutan ukuran (kebalikan akurasi); turbo dan large-v2 sama
    wer_id: float  # WER FLEURS bahasa Indonesia, persen
    wer_estimated: bool  # True: tak ada angka terbit; diperkirakan dari pernyataan resmi
    wer_en: float
    source: str
    cpu_cost: float = 0.0  # biaya CPU relatif terhadap small; 0 = params/244

    @property
    def repo(self) -> str:
        """Repositori Hugging Face yang dipakai faster-whisper untuk model ini (dijaga tes terhadap `faster_whisper.utils._MODELS`)."""
        return "mobiuslabsgmbh/faster-whisper-large-v3-turbo" if self.id == "large-v3-turbo" else f"Systran/faster-whisper-{self.id}"

    @property
    def download_mb(self) -> int:
        return self.params_m * 2  # repositori faster-whisper menyimpan bobot float16


_PAPER = "Radford dkk. 2022, Tabel 13 (FLEURS) dan Tabel 8"
CATALOG: list[AsrModel] = [
    AsrModel("tiny", 39, 1, 51.7, False, 12.4, _PAPER),
    AsrModel("base", 74, 2, 33.1, False, 8.9, _PAPER),
    AsrModel("small", 244, 3, 16.3, False, 6.1, _PAPER),
    AsrModel("medium", 769, 4, 10.2, False, 4.4, _PAPER),
    AsrModel("large-v2", 1550, 5, 7.1, False, 4.2, _PAPER),
    # turbo: encoder sebesar large (32 lapis), decoder 4 lapis; di CPU biayanya kira-kira 0,55 large.
    AsrModel("large-v3-turbo", 809, 5, 7.1, True, 4.2, "OpenAI: setara large-v2 (diskusi 2363)", cpu_cost=0.55 * 1550 / SMALL_PARAMS_M),
    AsrModel("large-v3", 1550, 6, 6.0, True, 3.8, "OpenAI: galat 10 sampai 20 persen di bawah large-v2 (diskusi 1762)"),
]


def by_id(model_id: str) -> AsrModel:
    for m in CATALOG:
        if m.id == model_id:
            return m
    raise KeyError(model_id)


def memory_mb(model: AsrModel, device: str, compute_type: str) -> int:
    return round(model.params_m * BYTES_PER_WEIGHT[compute_type] + OVERHEAD_MB[device])


def cpu_rtf(model: AsrModel, threads: int) -> float:
    cost = model.cpu_cost or model.params_m / SMALL_PARAMS_M
    return round(RTF_CONSTANT * cost / max(1, threads), 2)


@dataclass
class Recommendation:
    models: list[dict]
    recommended_id: str | None
    best: dict
    gpu_note: str | None


def _gpu_option(model: AsrModel, hw: Hardware, reserve_mb: int) -> dict:
    biggest = max(hw.gpus, key=lambda g: g.vram_total_mb)
    budget = round((biggest.vram_total_mb - reserve_mb) * GPU_BUDGET)
    allowed = [c for c in ("float16", "int8_float16", "int8") if c in hw.cuda_compute_types] or ["int8"]
    chosen = None
    for compute in allowed:
        need = memory_mb(model, "cuda", compute)
        chosen = {"device": "cuda", "compute_type": compute, "memory_mb": need, "budget_mb": budget, "rtf": None, "fits": need <= budget}
        if chosen["fits"]:
            break
    assert chosen is not None
    chosen["reason"] = None if chosen["fits"] else f"Butuh sekitar {chosen['memory_mb']} MB memori GPU, jatah {budget} MB."
    chosen["reason_code"] = None if chosen["fits"] else "memory"  # antarmuka menyusun kalimatnya sendiri dalam bahasa penggunanya
    return chosen


def _cpu_option(model: AsrModel, hw: Hardware, reserve_mb: int) -> dict:
    budget = round(hw.ram_total_mb * RAM_BUDGET) - reserve_mb
    need = memory_mb(model, "cpu", "int8")
    rtf = cpu_rtf(model, hw.cpu_count)
    reason, code = None, None
    if need > budget:
        reason, code = f"Butuh sekitar {need} MB memori RAM, jatah {max(0, budget)} MB.", "memory"
    elif rtf > MAX_RTF:
        reason, code = f"Diperkirakan {rtf:g} kali durasi rapat (lebih lambat dari rapat itu sendiri) pada {hw.cpu_count} CPU.", "speed"
    return {"device": "cpu", "compute_type": "int8", "memory_mb": need, "budget_mb": max(0, budget), "rtf": rtf, "fits": reason is None, "reason": reason, "reason_code": code}


def recommend(hw: Hardware, *, reserve_gpu_mb: int = 0, reserve_ram_mb: int = 0) -> Recommendation:
    """Model paling akurat (WER Indonesia terkecil; seri: yang lebih hemat memori) yang muat di GPU atau CPU; GPU didahulukan bila keduanya muat.
    `reserve_*` menyisihkan memori untuk model lain yang tinggal di perangkat yang sama (pyannote)."""
    rows = []
    for m in CATALOG:
        options = []
        if hw.cuda_usable and hw.gpus:
            options.append(_gpu_option(m, hw, reserve_gpu_mb))
        options.append(_cpu_option(m, hw, reserve_ram_mb))
        fitting = [o for o in options if o["fits"]]
        rows.append(
            {
                "id": m.id, "params_m": m.params_m, "wer_id": m.wer_id, "wer_estimated": m.wer_estimated, "wer_en": m.wer_en,
                "source": m.source, "download_mb": m.download_mb, "options": options, "fits": bool(fitting),
                "best": fitting[0] if fitting else None, "recommended": False,
            }
        )
    rows.sort(key=lambda r: (r["wer_id"], min(o["memory_mb"] for o in r["options"])))
    top = next((r for r in rows if r["fits"]), None)
    if top:
        top["recommended"] = True
    gpu_note = None
    if hw.gpus and not hw.cuda_usable:
        gpu_note = hw.cuda_problem
    return Recommendation(models=rows, recommended_id=top["id"] if top else None, best=dict(top["best"]) if top else {}, gpu_note=gpu_note)
