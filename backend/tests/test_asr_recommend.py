"""Katalog model ASR dan rekomendasi menurut perangkat (S17). Angka WER dan rumus memori dijelaskan di docs/spikes/ASR_MODELS.md."""
import pytest

from metups.services.asr_models import CATALOG, by_id, memory_mb, recommend
from metups.services.hardware import Gpu, Hardware


def hw(*, cpus=12, ram_gb=8.0, gpus=(), cuda_ok=True, cuda_types=("float16", "int8_float16", "int8", "float32")) -> Hardware:
    return Hardware(
        cpu_count=cpus,
        ram_total_mb=int(ram_gb * 1024),
        ram_available_mb=int(ram_gb * 1024 * 0.8),
        gpus=list(gpus),
        cuda_usable=cuda_ok and bool(gpus),
        cuda_problem=None if cuda_ok else "pustaka CUDA 12 (cuBLAS, cuDNN 9) tidak ditemukan",
        cpu_compute_types=["float32", "int8"],
        cuda_compute_types=list(cuda_types) if gpus and cuda_ok else [],
        in_docker=False,
    )


def gpu(vram_gb: float, name: str = "GPU uji") -> Gpu:
    return Gpu(name=name, vram_total_mb=int(vram_gb * 1024), vram_free_mb=int(vram_gb * 1024))


# --- katalog -------------------------------------------------------------------------------------------

def test_the_catalog_is_ordered_by_indonesian_accuracy_with_sources_and_honest_estimates():
    wers = [m.wer_id for m in sorted(CATALOG, key=lambda m: m.size_rank)]
    assert wers == sorted(wers, reverse=True)  # makin besar, makin akurat
    for m in CATALOG:
        assert m.source
        assert m.params_m > 0 and m.wer_id > 0
    # large-v3 dan turbo tak punya angka Indonesia terbit: harus ditandai perkiraan; yang lain angka dari makalah
    assert {m.id for m in CATALOG if m.wer_estimated} == {"large-v3", "large-v3-turbo"}


def test_only_multilingual_models_are_offered_because_meetings_may_be_indonesian():
    assert all(not m.id.endswith(".en") and "distil" not in m.id for m in CATALOG)
    assert {m.id for m in CATALOG} == {"tiny", "base", "small", "medium", "large-v2", "large-v3", "large-v3-turbo"}


@pytest.mark.parametrize(
    "model, device, compute, published",
    [
        ("large-v2", "cuda", "float16", 4525),  # README faster-whisper, RTX 3070 Ti
        ("large-v2", "cuda", "int8", 2926),
        ("small", "cpu", "float32", 2257),  # README faster-whisper, i7-12700K
        ("small", "cpu", "int8", 1477),
    ],
)
def test_the_memory_formula_matches_the_four_published_measurements(model, device, compute, published):
    assert abs(memory_mb(by_id(model), device, compute) - published) < 150


# --- rekomendasi -----------------------------------------------------------------------------------------

def test_a_big_gpu_gets_the_most_accurate_model_in_half_precision():
    r = recommend(hw(gpus=[gpu(24)]))
    assert r.recommended_id == "large-v3"
    assert (r.best["device"], r.best["compute_type"]) == ("cuda", "float16")


def test_a_4gb_laptop_gpu_gets_large_v3_in_int8_but_turbo_once_pyannote_shares_it():
    alone = recommend(hw(gpus=[gpu(4)]))
    assert alone.recommended_id == "large-v3" and alone.best["compute_type"] == "int8_float16"
    shared = recommend(hw(gpus=[gpu(4)]), reserve_gpu_mb=800)
    assert shared.recommended_id == "large-v3-turbo" and shared.best["device"] == "cuda"


def test_without_a_gpu_the_choice_depends_on_cpu_speed_so_slow_cpus_get_smaller_models():
    fast = recommend(hw(cpus=12, ram_gb=16))
    slow = recommend(hw(cpus=4, ram_gb=16))
    assert fast.recommended_id == "large-v3-turbo" and fast.best["device"] == "cpu" and fast.best["compute_type"] == "int8"
    assert slow.recommended_id == "small"  # medium dan di atasnya diperkirakan lebih lambat dari durasi rapat
    assert all(o["rtf"] <= 1.0 for m in slow.models for o in m["options"] if o["device"] == "cpu" and o["fits"])


def test_little_memory_rules_models_out_with_a_reason():
    r = recommend(hw(cpus=8, ram_gb=2))
    assert r.recommended_id in {"tiny", "base"}
    medium = next(m for m in r.models if m["id"] == "medium")
    assert not medium["fits"] and "memori" in medium["options"][0]["reason"].lower()
    assert recommend(hw(cpus=8, ram_gb=0.5)).recommended_id is None  # tak satu pun muat


def test_a_gpu_whose_cuda_libraries_are_missing_is_not_used_and_says_why():
    r = recommend(hw(gpus=[gpu(24)], cuda_ok=False))
    assert r.best["device"] == "cpu"
    assert "cuBLAS" in r.gpu_note


def test_models_are_listed_most_accurate_first_and_exactly_one_is_recommended():
    r = recommend(hw(gpus=[gpu(24)]))
    ids = [m["id"] for m in r.models]
    assert ids[0] in {"large-v3"} and ids[-1] == "tiny"
    assert [m["id"] for m in r.models if m["recommended"]] == [r.recommended_id]


def test_when_the_gpu_and_cpu_fit_the_same_model_the_gpu_is_preferred():
    r = recommend(hw(cpus=32, ram_gb=64, gpus=[gpu(24)]))
    assert r.best["device"] == "cuda"


def test_the_most_accurate_model_may_only_fit_the_cpu():
    r = recommend(hw(cpus=32, ram_gb=64, gpus=[gpu(2)]))  # GPU kecil, CPU besar: large-v3 muat di CPU
    assert r.recommended_id == "large-v3" and r.best["device"] == "cpu"


def test_every_option_carries_a_machine_readable_reason_so_the_ui_can_speak_either_language():
    runs = [recommend(hw(cpus=4, ram_gb=16, gpus=[gpu(2)])), recommend(hw(cpus=4, ram_gb=2))]  # CPU sedikit tetapi RAM longgar, lalu RAM sempit
    options = [o for r in runs for m in r.models for o in m["options"]]
    reasons = {(o["device"], o["reason_code"]) for o in options}
    assert ("cpu", "memory") in reasons and ("cpu", "speed") in reasons and ("cuda", "memory") in reasons and ("cpu", None) in reasons
    assert all((o["reason_code"] is None) == o["fits"] for o in options)


def test_every_catalog_model_names_the_same_hugging_face_repo_as_faster_whisper():
    utils = pytest.importorskip("faster_whisper.utils")
    from metups.services.asr_models import CATALOG

    assert {m.id: m.repo for m in CATALOG} == {m.id: utils._MODELS[m.id] for m in CATALOG}
