from metups.services import hardware as hwmod
from metups.services.hardware import Gpu, Hardware, cpu_count, detect, parse_nvidia_smi, ram_mb

MEMINFO = "MemTotal:       16045056 kB\nMemFree:         1000000 kB\nMemAvailable:    9000000 kB\nBuffers: 1 kB\n"


def reader(files: dict[str, str]):
    return lambda path: files.get(path)


def test_nvidia_smi_output_becomes_gpus_even_when_the_name_has_a_comma():
    out = "NVIDIA GeForce RTX 3050 Laptop GPU, 4096, 3500\nNVIDIA A100, 80GB, 81920, 81000\n"
    assert parse_nvidia_smi(out) == [Gpu("NVIDIA GeForce RTX 3050 Laptop GPU", 4096, 3500), Gpu("NVIDIA A100, 80GB", 81920, 81000)]
    assert parse_nvidia_smi("") == [] and parse_nvidia_smi("bukan keluaran yang benar") == []


def test_ram_comes_from_proc_meminfo_in_megabytes():
    assert ram_mb(reader({"/proc/meminfo": MEMINFO})) == (15669, 8789)


def test_a_cgroup_memory_limit_caps_the_total_and_available():
    files = {"/proc/meminfo": MEMINFO, "/sys/fs/cgroup/memory.max": str(4 * 1024**3), "/sys/fs/cgroup/memory.current": str(1 * 1024**3)}
    assert ram_mb(reader(files)) == (4096, 3072)


def test_an_unlimited_cgroup_leaves_the_machine_total():
    assert ram_mb(reader({"/proc/meminfo": MEMINFO, "/sys/fs/cgroup/memory.max": "max"}))[0] == 15669


def test_a_cgroup_cpu_quota_caps_the_cpu_count():
    assert cpu_count(reader({"/sys/fs/cgroup/cpu.max": "200000 100000"})) <= 2
    unlimited = cpu_count(reader({"/sys/fs/cgroup/cpu.max": "max 100000"}))
    assert unlimited >= 1 and unlimited == cpu_count(reader({}))
    assert cpu_count(reader({"/sys/fs/cgroup/cpu.max": "garbage"})) >= 1


def run(*, smi=(), libs=False, torch=False, ct2=(0, ["float32", "int8"], []), files=None):
    return detect(smi=lambda: list(smi), libs=lambda: libs, torch_cuda=lambda: torch, ct2=lambda: ct2, read=reader(files or {"/proc/meminfo": MEMINFO}))


def test_no_gpu_means_cpu_only():
    h = run()
    assert h.gpus == [] and not h.cuda_usable and h.cuda_problem is None and h.cuda_compute_types == []
    assert h.cpu_compute_types == ["float32", "int8"] and h.ram_total_mb == 15669


def test_a_gpu_that_ctranslate2_can_use_is_usable_with_its_compute_types():
    h = run(smi=[Gpu("RTX", 4096, 3000)], ct2=(1, ["int8"], ["float16", "int8"]))
    assert h.cuda_usable and h.cuda_compute_types == ["float16", "int8"] and h.cuda_problem is None


def test_a_visible_gpu_without_cuda_libraries_is_listed_but_not_usable_and_says_why():
    h = run(smi=[Gpu("RTX", 4096, 3000)], libs=False, ct2=(0, ["int8"], []))
    assert h.gpus and not h.cuda_usable and "cuBLAS" in h.cuda_problem and h.cuda_compute_types == []


def test_libraries_present_but_ctranslate2_blind_to_cuda_is_reported_differently():
    h = run(smi=[Gpu("RTX", 4096, 3000)], libs=True, ct2=(0, ["int8"], []))
    assert not h.cuda_usable and "CTranslate2" in h.cuda_problem


def test_ctranslate2_seeing_a_device_without_nvidia_smi_still_counts():
    h = run(smi=[], ct2=(1, ["int8"], ["float16", "int8"]))
    assert h.cuda_usable and h.gpus[0].vram_total_mb == 0


def test_the_report_survives_a_round_trip_through_json_storage():
    h = Hardware(8, 16000, 9000, [Gpu("RTX", 4096, 3000)], True, None, ["int8"], ["float16"], True)
    assert Hardware.from_dict(h.to_dict()) == h


def test_detect_runs_for_real_on_this_machine_without_raising():
    h = hwmod.detect()
    assert h.cpu_count >= 1 and h.ram_total_mb > 0
