"""Skrip pemasangan di host: mendeteksi perangkat sebenarnya (termasuk batas Docker), memilih model, menulis .env (S17)."""
from pathlib import Path

import pytest

from metups import setup_asr
from metups.services.hardware import Gpu, Hardware

SECRET = "hf_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"


def host(*, cpus=12, ram_gb=16.0, gpus=()) -> Hardware:
    return Hardware(cpus, int(ram_gb * 1024), int(ram_gb * 1024 * 0.6), list(gpus), False, None, ["float32", "int8"], [], False)


RTX = Gpu("NVIDIA GeForce RTX 3050 Laptop GPU", 4096, 3442)


class Runner:
    """Perintah luar palsu: jawaban menurut awalan perintah; mencatat semua pemanggilan."""

    def __init__(self, answers: dict[str, tuple[int, str]]):
        self.answers, self.calls = answers, []

    def __call__(self, cmd: list[str]) -> tuple[int, str]:
        self.calls.append(cmd)
        for prefix, answer in self.answers.items():
            if " ".join(cmd).startswith(prefix):
                return answer
        return 127, ""


DOCKER_INFO = "docker info --format"
DOCKER_OK = {DOCKER_INFO: (0, "12 8129818624"), "docker image inspect": (0, "[]"), "docker run": (0, "NVIDIA GeForce RTX 3050 Laptop GPU, 4096, 3442")}
DOCKER_CPU_ONLY = {**DOCKER_OK, "docker run": (125, 'docker: Error response from daemon: could not select device driver "" with capabilities: [[gpu]]')}


# --- Docker --------------------------------------------------------------------------------------------------

def test_docker_info_gives_the_limits_of_the_docker_vm():
    assert setup_asr.parse_docker_info("12 8129818624") == (12, 7753)
    assert setup_asr.parse_docker_info("bukan angka") is None and setup_asr.parse_docker_info("") is None


def test_probe_reports_a_gpu_docker_can_hand_over():
    d = setup_asr.probe_docker(Runner(DOCKER_OK))
    assert (d.cpus, d.mem_mb, d.gpu_ok) == (12, 7753, True) and d.gpus == [Gpu("NVIDIA GeForce RTX 3050 Laptop GPU", 4096, 3442)]


def test_probe_reports_a_gpu_docker_cannot_use_with_the_reason():
    d = setup_asr.probe_docker(Runner(DOCKER_CPU_ONLY))
    assert d.gpu_ok is False and d.gpus == [] and "device driver" in d.gpu_note


def test_probe_without_a_local_image_leaves_the_gpu_question_open():
    d = setup_asr.probe_docker(Runner({DOCKER_INFO: (0, "8 4294967296"), "docker image inspect": (1, "")}))
    assert d.gpu_ok is None and "image" in d.gpu_note.lower()


def test_no_docker_means_no_probe():
    assert setup_asr.probe_docker(Runner({})) is None


def test_inside_docker_the_vm_limits_replace_the_machines_and_an_unusable_gpu_is_dropped():
    vm = setup_asr.DockerInfo(cpus=8, mem_mb=8192, gpu_ok=False, gpus=[], gpu_note="x")
    hw = setup_asr.docker_hardware(host(cpus=12, ram_gb=32, gpus=[RTX]), vm)
    assert (hw.cpu_count, hw.ram_total_mb, hw.gpus, hw.cuda_usable) == (8, 8192, [], False)
    with_gpu = setup_asr.DockerInfo(cpus=12, mem_mb=8192, gpu_ok=True, gpus=[Gpu("RTX", 4096, 3000)], gpu_note=None)
    hw2 = setup_asr.docker_hardware(host(gpus=[RTX]), with_gpu)
    assert hw2.cuda_usable and hw2.gpus[0].vram_total_mb == 4096 and "int8_float16" in hw2.cuda_compute_types


# --- .env ------------------------------------------------------------------------------------------------------

def test_update_env_replaces_only_the_asr_keys_and_keeps_everything_else_byte_for_byte():
    before = f"SECRET_KEY=abc\nASR_MODEL=small\n# ASR_DEVICE=cuda\nHF_TOKEN={SECRET}\nASR_COMPUTE_TYPE=float32"  # tanpa baris baru di akhir
    after = setup_asr.update_env(before, {"ASR_MODEL": "large-v3", "ASR_DEVICE": "cuda", "ASR_COMPUTE_TYPE": "int8_float16"})
    assert after == f"SECRET_KEY=abc\nASR_MODEL=large-v3\n# ASR_DEVICE=cuda\nHF_TOKEN={SECRET}\nASR_COMPUTE_TYPE=int8_float16\nASR_DEVICE=cuda\n"


def test_update_env_into_an_empty_or_crlf_file():
    assert setup_asr.update_env("", {"ASR_MODEL": "small"}) == "ASR_MODEL=small\n"
    assert setup_asr.update_env("A=1\r\n", {"ASR_MODEL": "small"}) == "A=1\r\nASR_MODEL=small\r\n"


# --- alur utama -------------------------------------------------------------------------------------------------

def run(tmp_path: Path, argv, *, hw=None, runner=None, answers=(), env_text="SECRET_KEY=abc\n", capsys=None):
    env = tmp_path / ".env"
    if env_text is not None:
        env.write_text(env_text, encoding="utf-8")
    replies = iter(answers)
    code = setup_asr.main(
        ["--env", str(env), "--no-build", "--no-download", *argv],  # alur pilih saja; membangun dan mengunduh diuji di bagian bawah
        detect=lambda: hw or host(),
        run=runner or Runner({}),
        ask=lambda prompt: next(replies),
        live=lambda cmd, cwd: 0,  # tes tak boleh menjalankan docker sungguhan
    )
    return code, env


def test_with_yes_it_takes_the_recommendation_for_docker_without_a_gpu_and_writes_env(tmp_path, capsys):
    code, env = run(tmp_path, ["--yes"], hw=host(cpus=12, ram_gb=16, gpus=[RTX]), runner=Runner(DOCKER_CPU_ONLY))
    out = capsys.readouterr().out
    text = env.read_text(encoding="utf-8")
    assert code == 0 and "ASR_MODEL=large-v3-turbo" in text and "ASR_DEVICE=cpu" in text and "ASR_COMPUTE_TYPE=int8" in text
    assert "SECRET_KEY=abc" in text
    assert "Docker belum bisa memakai GPU" in out and "docker compose up -d --build" in out and "docker-compose.gpu.yml" not in out.split("Langkah berikutnya")[1]


def test_a_gpu_docker_can_use_leads_to_the_gpu_compose_file(tmp_path, capsys):
    code, env = run(tmp_path, ["--yes"], hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK))
    out = capsys.readouterr().out
    text = env.read_text(encoding="utf-8")
    assert code == 0 and "ASR_MODEL=large-v3" in text and "ASR_DEVICE=cuda" in text and "ASR_COMPUTE_TYPE=int8_float16" in text
    assert "-f docker-compose.yml -f docker-compose.gpu.yml" in out


def test_a_hugging_face_token_reserves_room_for_pyannote_and_is_never_printed(tmp_path, capsys):
    code, env = run(tmp_path, ["--yes"], hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), env_text=f"HF_TOKEN={SECRET}\n")
    out = capsys.readouterr().out
    assert code == 0 and "ASR_MODEL=large-v3-turbo" in env.read_text(encoding="utf-8")  # large-v3 tak muat bersama pyannote di GPU 4 GB
    assert SECRET not in out and SECRET in env.read_text(encoding="utf-8")


def test_interactive_choice_by_number_or_name_and_enter_for_the_recommendation(tmp_path, capsys):
    code, env = run(tmp_path, [], hw=host(cpus=12, ram_gb=16), runner=Runner(DOCKER_CPU_ONLY), answers=[""])
    assert code == 0 and "ASR_MODEL=large-v3-turbo" in env.read_text(encoding="utf-8")
    code, env = run(tmp_path, [], hw=host(cpus=12, ram_gb=16), runner=Runner(DOCKER_CPU_ONLY), answers=["small"])
    assert "ASR_MODEL=small" in env.read_text(encoding="utf-8")
    out = capsys.readouterr().out
    number = next(line.split()[0] for line in out.splitlines() if line.strip().endswith("medium") or " medium " in line)  # nomor baris model medium
    code, env = run(tmp_path, [], hw=host(cpus=12, ram_gb=16), runner=Runner(DOCKER_CPU_ONLY), answers=[number.rstrip(".")])
    assert "ASR_MODEL=medium" in env.read_text(encoding="utf-8")


def test_a_model_that_does_not_fit_needs_an_explicit_yes(tmp_path, capsys):
    code, env = run(tmp_path, [], hw=host(cpus=4, ram_gb=4), runner=Runner(DOCKER_CPU_ONLY), answers=["large-v3", "n"])
    assert code == 1 and "ASR_MODEL" not in env.read_text(encoding="utf-8")
    code, env = run(tmp_path, [], hw=host(cpus=4, ram_gb=4), runner=Runner(DOCKER_CPU_ONLY), answers=["large-v3", "y"])
    text = env.read_text(encoding="utf-8")
    assert code == 0 and "ASR_MODEL=large-v3" in text and "ASR_DEVICE=auto" in text


def test_when_nothing_fits_it_says_so_and_leaves_env_alone(tmp_path, capsys):
    code, env = run(tmp_path, ["--yes"], hw=host(cpus=2, ram_gb=0.5), runner=Runner(DOCKER_CPU_ONLY))
    assert code == 1 and "Tidak ada model yang muat" in capsys.readouterr().out and env.read_text(encoding="utf-8") == "SECRET_KEY=abc\n"


def test_native_target_uses_the_host_directly_and_never_calls_docker(tmp_path):
    runner = Runner(DOCKER_OK)
    code, env = run(tmp_path, ["--yes", "--target", "native"], hw=host(cpus=12, ram_gb=16), runner=runner)
    assert code == 0 and runner.calls == [] and "ASR_MODEL=large-v3-turbo" in env.read_text(encoding="utf-8")


def test_no_write_only_prints_and_a_missing_env_file_is_created(tmp_path):
    code, env = run(tmp_path, ["--yes", "--no-write"], hw=host(cpus=12, ram_gb=16), runner=Runner(DOCKER_CPU_ONLY))
    assert code == 0 and env.read_text(encoding="utf-8") == "SECRET_KEY=abc\n"
    fresh = tmp_path / "baru" / ".env"
    fresh.parent.mkdir()
    code = setup_asr.main(["--env", str(fresh), "--yes", "--no-build", "--no-download"], detect=lambda: host(cpus=12, ram_gb=16), run=Runner(DOCKER_CPU_ONLY), ask=lambda p: "", live=lambda cmd, cwd: 0)
    assert code == 0 and "ASR_MODEL=" in fresh.read_text(encoding="utf-8")


def test_an_explicit_model_flag_skips_the_question(tmp_path):
    code, env = run(tmp_path, ["--model", "small"], hw=host(cpus=12, ram_gb=16), runner=Runner(DOCKER_CPU_ONLY))
    assert code == 0 and "ASR_MODEL=small" in env.read_text(encoding="utf-8")
    code, _ = run(tmp_path, ["--model", "gpt-4"], hw=host(), runner=Runner(DOCKER_CPU_ONLY))
    assert code == 2


# --- membangun image dan mengunduh model (urutan: pilih, bangun, unduh, jalankan) -------------------------------------

class Live:
    """Perintah panjang yang keluarannya tampil langsung (build dan unduhan): dicatat dan dijawab menurut daftar kode keluar."""

    def __init__(self, codes=()):
        self.calls, self.codes = [], list(codes)

    def __call__(self, cmd: list[str], cwd: Path) -> int:
        self.calls.append((cmd, cwd))
        return self.codes.pop(0) if self.codes else 0


def flow(tmp_path, argv, *, hw=None, runner=None, live=None, answers=(), env_text="SECRET_KEY=abc\n"):
    env = tmp_path / ".env"
    env.write_text(env_text, encoding="utf-8")
    replies = iter(answers)
    code = setup_asr.main(["--env", str(env), *argv], detect=lambda: hw or host(cpus=12, ram_gb=16), run=runner or Runner(DOCKER_CPU_ONLY), ask=lambda p: next(replies), live=live or Live())
    return code, env


def test_with_yes_the_docker_flow_is_choose_then_build_then_download(tmp_path, capsys):
    live = Live()
    code, env = flow(tmp_path, ["--yes"], live=live)
    cmds = [" ".join(c) for c, _ in live.calls]
    assert code == 0
    assert cmds == ["docker compose build", "docker compose run --rm --no-deps worker python -m metups.cli download-asr --model large-v3-turbo"]
    assert all(cwd == tmp_path for _, cwd in live.calls)  # compose membaca .env di folder proyek
    out = capsys.readouterr().out
    assert "docker compose up -d" in out.split("Langkah berikutnya")[1]


def test_a_gpu_choice_builds_and_downloads_with_the_gpu_compose_file(tmp_path):
    live = Live()
    code, _ = flow(tmp_path, ["--yes"], hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), live=live)
    cmds = [" ".join(c) for c, _ in live.calls]
    assert code == 0 and cmds[0] == "docker compose -f docker-compose.yml -f docker-compose.gpu.yml build"
    assert cmds[1].startswith("docker compose -f docker-compose.yml -f docker-compose.gpu.yml run --rm --no-deps worker python -m metups.cli download-asr --model large-v3")


def test_questions_are_asked_without_yes_and_no_means_skip(tmp_path):
    live = Live()
    code, _ = flow(tmp_path, [], live=live, answers=["", "n", "n"])  # model: Enter; bangun: tidak; unduh: tidak
    assert code == 0 and live.calls == []
    live = Live()
    flow(tmp_path, [], live=live, answers=["", "y", "y"])
    assert [c[1] for c, _ in live.calls] == ["compose", "compose"]


def test_flags_override_the_questions(tmp_path):
    live = Live()
    flow(tmp_path, ["--yes", "--no-build", "--no-download"], live=live)
    assert live.calls == []
    live = Live()
    flow(tmp_path, ["--yes", "--no-build"], live=live)
    assert [" ".join(c) for c, _ in live.calls] == ["docker compose run --rm --no-deps worker python -m metups.cli download-asr --model large-v3-turbo"]


def test_a_failed_build_stops_before_the_download_and_keeps_the_env_choice(tmp_path, capsys):
    live = Live(codes=[1])
    code, env = flow(tmp_path, ["--yes"], live=live)
    assert code == 1 and len(live.calls) == 1 and "ASR_MODEL=large-v3-turbo" in env.read_text(encoding="utf-8")
    assert "docker compose build" in capsys.readouterr().out  # perintah untuk mengulang


def test_a_failed_download_tells_how_to_retry_and_does_not_lose_the_env_choice(tmp_path, capsys):
    live = Live(codes=[0, 1])
    code, _ = flow(tmp_path, ["--yes"], live=live)
    out = capsys.readouterr().out
    assert code == 1 and "download-asr --model large-v3-turbo" in out and "Unduhan gagal" in out


def test_native_downloads_through_uv_and_never_builds(tmp_path, monkeypatch):
    monkeypatch.setattr(setup_asr.shutil, "which", lambda name: "/usr/bin/uv" if name == "uv" else None)
    live = Live()
    code, _ = flow(tmp_path, ["--yes", "--target", "native"], live=live)
    cmds = [" ".join(c) for c, _ in live.calls]
    assert code == 0 and cmds == ["uv run --project backend --extra asr python -m metups.cli download-asr --model large-v3-turbo"]


def test_native_without_uv_prints_the_command_instead(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(setup_asr.shutil, "which", lambda name: None)
    live = Live()
    code, _ = flow(tmp_path, ["--yes", "--target", "native"], live=live)
    assert code == 0 and live.calls == [] and "download-asr --model large-v3-turbo" in capsys.readouterr().out


# --- .env asli berisi rahasia: bytes lain tak boleh berubah, penulisan atomik --------------------------------------------

def test_the_env_file_keeps_its_line_endings_byte_for_byte(tmp_path):
    for nl in (b"\n", b"\r\n"):
        env = tmp_path / ".env"
        env.write_bytes(b"SECRET_KEY=abc" + nl + b"ASR_MODEL=small" + nl + b"HF_TOKEN=x" + nl)
        code = setup_asr.main(["--env", str(env), "--yes", "--no-build", "--no-download"], detect=lambda: host(cpus=12, ram_gb=16), run=Runner(DOCKER_CPU_ONLY), ask=lambda p: "", live=lambda c, w: 0)
        data = env.read_bytes()
        assert code == 0 and b"ASR_MODEL=large-v3-turbo" + nl in data and b"SECRET_KEY=abc" + nl in data and b"HF_TOKEN=x" + nl in data
        assert data.count(b"\r\n") == (data.count(b"\n") if nl == b"\r\n" else 0)  # tak ada \r\r\n dan tak ada CRLF yang muncul sendiri


def test_a_failed_write_leaves_the_original_env_untouched_and_no_temp_file(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_bytes(b"SECRET_KEY=abc\n")
    monkeypatch.setattr(setup_asr.os, "replace", lambda *a: (_ for _ in ()).throw(OSError("disk penuh")))
    with pytest.raises(OSError):
        setup_asr.write_env(env, {"ASR_MODEL": "small"})
    assert env.read_bytes() == b"SECRET_KEY=abc\n" and [p.name for p in tmp_path.iterdir()] == [".env"]


# --- --json: bahan untuk antarmuka TUI (kode dan angka, bukan kalimat; satu-satunya perekomendasi tetap Python) -------------------

import json


def analysis(tmp_path, argv=(), *, hw=None, runner=None, env_text="SECRET_KEY=abc\n", capsys=None):
    env = tmp_path / ".env"
    env.write_bytes(env_text.encode("utf-8"))  # bita apa adanya: write_text di Windows mengubah LF menjadi CRLF
    boom = lambda *a, **k: (_ for _ in ()).throw(AssertionError("mode --json tak boleh bertanya, membangun, atau menulis"))  # noqa: E731
    code = setup_asr.main(["--env", str(env), "--json", *argv], detect=lambda: hw or host(cpus=12, ram_gb=16), run=runner or Runner(DOCKER_CPU_ONLY), ask=boom, live=boom)
    out = capsys.readouterr().out
    return code, json.loads(out), env  # seluruh stdout harus satu dokumen JSON


def test_json_is_one_document_with_codes_and_numbers_and_touches_nothing(tmp_path, capsys):
    code, doc, env = analysis(tmp_path, capsys=capsys)
    assert code == 0 and env.read_bytes() == b"SECRET_KEY=abc\n"
    assert doc["schema"] == 1 and doc["target"] == "docker" and doc["recommended_id"] == "large-v3-turbo" and doc["pyannote"] is False
    assert doc["hardware"]["cpu_count"] == 12 and doc["docker"]["cpus"] == 12
    row = next(m for m in doc["models"] if m["id"] == "small")
    assert row["fits"] and row["wer_id"] == 16.3 and row["download_mb"] == 488 and row["option"]["memory_mb"] == 1444
    assert all("reason" not in m["option"] for m in doc["models"])  # kalimat disusun antarmuka menurut bahasa pilihan pengguna
    not_fit = next(m for m in doc["models"] if m["id"] == "large-v3")
    assert not not_fit["fits"] and not_fit["option"]["reason_code"] == "speed" and not_fit["option"]["rtf"] > 1


def test_json_carries_the_exact_commands_for_each_model_so_the_ui_knows_no_compose_layout(tmp_path, capsys):
    _, doc, _ = analysis(tmp_path, capsys=capsys)
    plan = next(m for m in doc["models"] if m["id"] == "small")["plan"]
    assert plan["env"] == {"ASR_MODEL": "small", "ASR_DEVICE": "cpu", "ASR_COMPUTE_TYPE": "int8"}
    assert plan["build"] == ["docker", "compose", "build"] and plan["up"] == ["docker", "compose", "up", "-d", "--build"]
    assert plan["download"] == ["docker", "compose", "run", "--rm", "--no-deps", "worker", "python", "-m", "metups.cli", "download-asr", "--model", "small"]
    assert plan["cwd"] == str(tmp_path.resolve())
    _, gpu, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), capsys=capsys)
    g = next(m for m in gpu["models"] if m["id"] == "large-v3-turbo")["plan"]
    assert g["env"]["ASR_DEVICE"] == "cuda" and g["build"][:6] == ["docker", "compose", "-f", "docker-compose.yml", "-f", "docker-compose.gpu.yml"]
    assert g["up"][-3:] == ["up", "-d", "--build"]


def test_json_for_a_model_that_does_not_fit_marks_the_plan_and_uses_auto_int8(tmp_path, capsys):
    _, doc, _ = analysis(tmp_path, hw=host(cpus=4, ram_gb=4), capsys=capsys)
    plan = next(m for m in doc["models"] if m["id"] == "large-v3")["plan"]
    assert plan["fits"] is False and plan["env"]["ASR_DEVICE"] == "auto" and plan["env"]["ASR_COMPUTE_TYPE"] == "int8"


def test_json_native_has_no_build_or_up_and_downloads_through_uv(tmp_path, capsys):
    _, doc, _ = analysis(tmp_path, ["--target", "native"], runner=Runner(DOCKER_OK), capsys=capsys)
    plan = next(m for m in doc["models"] if m["id"] == "small")["plan"]
    assert doc["target"] == "native" and doc["docker"] is None
    assert plan["build"] is None and plan["up"] is None and plan["download"][:4] == ["uv", "run", "--project", "backend"]


def test_json_docker_gpu_notes_are_codes_with_the_raw_text_only_for_real_errors(tmp_path, capsys):
    _, err, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner(DOCKER_CPU_ONLY), capsys=capsys)
    assert err["docker"]["gpu_ok"] is False and err["docker"]["gpu_code"] == "error" and "device driver" in err["docker"]["gpu_raw"]
    _, noimg, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner({DOCKER_INFO: (0, "8 4294967296"), "docker image inspect": (1, "")}), capsys=capsys)
    assert noimg["docker"]["gpu_ok"] is None and noimg["docker"]["gpu_code"] == "no_image" and noimg["docker"]["gpu_raw"] is None
    _, ok, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), capsys=capsys)
    assert ok["docker"]["gpu_ok"] is True and ok["docker"]["gpu_code"] is None and ok["host_gpus"][0]["name"].startswith("NVIDIA")


def test_json_reserves_room_for_pyannote_when_the_token_is_set_and_never_leaks_it(tmp_path, capsys):
    _, doc, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), env_text=f"HF_TOKEN={SECRET}\n", capsys=capsys)
    assert doc["pyannote"] is True and doc["recommended_id"] == "large-v3-turbo" and SECRET not in json.dumps(doc)


def test_json_without_docker_reachable_for_target_docker_is_an_error_code_not_a_traceback(tmp_path, capsys):
    env = tmp_path / ".env"
    env.write_text("", encoding="utf-8")
    code = setup_asr.main(["--env", str(env), "--json", "--target", "docker"], detect=lambda: host(), run=Runner({}), ask=None, live=None)
    doc = json.loads(capsys.readouterr().out)
    assert code == 1 and doc["error"] == "docker_unreachable"


# --- contrato dengan antarmuka TUI: berkas contoh di tools/setup-asr/test/fixtures harus sama dengan keluaran --json ---------------------
# Perubahan skema atau angka di Python membuat tes ini gagal sampai contoh diperbarui: UPDATE_FIXTURES=1 pytest tests/test_setup_asr.py -k fixtures

import os

FIXTURES = Path(__file__).resolve().parents[2] / "tools" / "setup-asr" / "test" / "fixtures"
SCENARIOS = {
    "docker-gpu": dict(hw=lambda: host(gpus=[RTX]), runner=lambda: Runner(DOCKER_OK), argv=[], env=""),
    "docker-gpu-pyannote": dict(hw=lambda: host(gpus=[RTX]), runner=lambda: Runner(DOCKER_OK), argv=[], env=f"HF_TOKEN={SECRET}\n"),
    "docker-gpu-seeded": dict(hw=lambda: host(gpus=[RTX]), runner=lambda: Runner(DOCKER_OK), argv=[], env=f"HF_TOKEN={SECRET}\n", seed=True),
    "docker-gpu-error": dict(hw=lambda: host(gpus=[RTX]), runner=lambda: Runner(DOCKER_CPU_ONLY), argv=[], env=""),
    "docker-no-image": dict(hw=lambda: host(gpus=[RTX]), runner=lambda: Runner({DOCKER_INFO: (0, "8 4294967296"), "docker image inspect": (1, "")}), argv=[], env=""),
    "native-small-cpu": dict(hw=lambda: host(cpus=4, ram_gb=4), runner=lambda: Runner({}), argv=["--target", "native"], env=""),
}


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_ui_fixtures_match_the_json_output(name, tmp_path, capsys, monkeypatch):
    sc = SCENARIOS[name]
    cache = _host_cache(tmp_path) if sc.get("seed") else None
    monkeypatch.setattr(setup_asr, "host_hf_cache", lambda: cache)
    _, doc, _ = analysis(tmp_path, sc["argv"], hw=sc["hw"](), runner=sc["runner"](), env_text=sc["env"], capsys=capsys)
    for m in doc["models"]:
        m["plan"]["cwd"] = "/proj"
    text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
    if cache is not None:
        text = text.replace(json.dumps(str(cache))[1:-1], "/hfcache")  # folder sementara tes tak ikut kontrak
    target = FIXTURES / f"{name}.json"
    if os.environ.get("UPDATE_FIXTURES"):
        FIXTURES.mkdir(parents=True, exist_ok=True)
        target.write_bytes(text.encode("utf-8"))
    assert target.read_bytes().decode("utf-8").replace("\r\n", "\n") == text, f"contoh {name} basi; jalankan: UPDATE_FIXTURES=1 pytest tests/test_setup_asr.py -k fixtures"
    assert SECRET not in text


# --- cache Hugging Face di host: model yang sudah ada disalin ke Docker, bukan diunduh ulang ---------------------------------

_REAL_HOST_HF_CACHE = setup_asr.host_hf_cache if hasattr(setup_asr, "host_hf_cache") else None  # diambil sebelum tes menggantinya


@pytest.fixture(autouse=True)
def _no_real_host_cache(monkeypatch):
    monkeypatch.setattr(setup_asr, "host_hf_cache", lambda: None)  # tes tak boleh bergantung pada cache laptop yang menjalankannya


def _host_cache(tmp_path, repo="mobiuslabsgmbh/faster-whisper-large-v3-turbo", *, weights=True):
    cache = tmp_path / "hfcache"
    snap = cache / ("models--" + repo.replace("/", "--")) / "snapshots" / "abc"
    snap.mkdir(parents=True)
    if weights:
        (snap / "model.bin").write_bytes(b"w")
    return cache


def test_a_complete_model_in_the_host_cache_is_mounted_read_only_for_docker_and_marked_cached(tmp_path, capsys, monkeypatch):
    cache = _host_cache(tmp_path)
    monkeypatch.setattr(setup_asr, "host_hf_cache", lambda: cache)
    _, doc, _ = analysis(tmp_path, hw=host(gpus=[RTX]), runner=Runner(DOCKER_OK), env_text=f"HF_TOKEN={SECRET}\n", capsys=capsys)
    turbo = next(m for m in doc["models"] if m["id"] == "large-v3-turbo")
    small = next(m for m in doc["models"] if m["id"] == "small")
    assert turbo["host_cached"] is True and small["host_cached"] is False
    d = turbo["plan"]["download"]
    assert f"{cache}:/seed:ro" in d and d.index("-v") < d.index("worker")  # opsi -v sebelum nama layanan
    assert d[-2:] == ["--seed", "/seed"]
    assert "--seed" not in small["plan"]["download"] and "-v" not in small["plan"]["download"]


def test_a_partial_download_in_the_host_cache_does_not_count(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(setup_asr, "host_hf_cache", lambda: _host_cache(tmp_path, weights=False))
    _, doc, _ = analysis(tmp_path, capsys=capsys)
    assert next(m for m in doc["models"] if m["id"] == "large-v3-turbo")["host_cached"] is False


def test_native_shares_the_host_cache_so_no_mount_is_needed(tmp_path, capsys, monkeypatch):
    cache = _host_cache(tmp_path)
    monkeypatch.setattr(setup_asr, "host_hf_cache", lambda: cache)
    _, doc, _ = analysis(tmp_path, ["--target", "native"], capsys=capsys)
    turbo = next(m for m in doc["models"] if m["id"] == "large-v3-turbo")
    assert turbo["host_cached"] is True and "--seed" not in turbo["plan"]["download"] and "-v" not in turbo["plan"]["download"]


def test_host_hf_cache_follows_the_hugging_face_environment(tmp_path, monkeypatch):
    for var in ("HF_HUB_CACHE", "HF_HOME"):
        monkeypatch.delenv(var, raising=False)
    (tmp_path / "hub").mkdir()
    monkeypatch.setenv("HF_HUB_CACHE", str(tmp_path / "hub"))
    assert _REAL_HOST_HF_CACHE() == tmp_path / "hub"
    monkeypatch.delenv("HF_HUB_CACHE")
    monkeypatch.setenv("HF_HOME", str(tmp_path))
    assert _REAL_HOST_HF_CACHE() == tmp_path / "hub"
    monkeypatch.setenv("HF_HOME", str(tmp_path / "nada"))
    assert _REAL_HOST_HF_CACHE() is None  # folder tak ada: tak ada yang dipasang
