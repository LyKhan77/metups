"""Pilihan model ASR oleh admin: penyimpanan, pemakaian di worker, unduhan, dan API (S17.2)."""
import shutil
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from helpers import csrf_headers, login

from metups.config import get_settings
from metups.errors import Conflict, InvalidInput
from metups.providers.fakes import FakeASR
from metups.providers.whisper import FasterWhisperASR
from metups.services import asr_settings as svc
from metups.services.meetings import create_meeting
from metups.services.hardware import Gpu, Hardware


@pytest.fixture(autouse=True)
def fresh_settings(monkeypatch):
    monkeypatch.setenv("PROVIDERS_MODE", "demo")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def cpu_box(cpus=12, ram_gb=16.0) -> Hardware:
    return Hardware(cpus, int(ram_gb * 1024), int(ram_gb * 1024 * 0.8), [], False, None, ["float32", "int8"], [], False)


def gpu_box(vram_gb=4.0) -> Hardware:
    g = Gpu("RTX 3050", int(vram_gb * 1024), int(vram_gb * 1024))
    return Hardware(12, 16 * 1024, 12 * 1024, [g], True, None, ["float32", "int8"], ["float16", "int8_float16", "int8"], False)


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


@pytest.fixture
def meeting_with_audio(db, member, data_dir):
    def make():
        m = create_meeting(db, member, "Rapat ASR", datetime(2026, 12, 14, 3, 0, tzinfo=UTC), [])
        target = data_dir / "audio" / str(m.id) / "original.bin"
        target.parent.mkdir(parents=True)
        shutil.copy(Path(__file__).parent / "fixtures" / "tiny.wav", target)
        m.audio_path = target.relative_to(data_dir).as_posix()
        m.status = "queued"
        db.commit()
        return m

    return make


def as_user(client, user) -> TestClient:
    c = TestClient(client.app)
    assert login(c, user).status_code == 200
    return c


# --- perangkat dari worker --------------------------------------------------------------------------------

def test_the_workers_hardware_report_is_stored_and_read_back(db):
    assert svc.load_hardware(db) == (None, None, False)
    svc.record_hardware(db, gpu_box(), pyannote=True)
    hw, at, pyannote = svc.load_hardware(db)
    assert hw == gpu_box() and pyannote is True and at is not None


# --- pilihan -----------------------------------------------------------------------------------------------

def test_nothing_is_selected_until_the_admin_chooses_and_env_is_the_fallback(db, monkeypatch):
    monkeypatch.setenv("ASR_MODEL", "small")
    monkeypatch.setenv("ASR_DEVICE", "cpu")
    monkeypatch.setenv("ASR_COMPUTE_TYPE", "int8")
    get_settings.cache_clear()
    assert svc.get_selection(db) is None
    assert svc.effective(db, get_settings()) == ("small", "cpu", "int8")


def test_choosing_a_model_stores_the_best_device_and_precision_for_the_reported_hardware(db):
    svc.record_hardware(db, gpu_box(24), pyannote=False)
    chosen = svc.save_selection(db, "large-v3")
    assert chosen == {"model": "large-v3", "device": "cuda", "compute_type": "float16", "fits": True}
    assert svc.effective(db, get_settings()) == ("large-v3", "cuda", "float16")


def test_a_model_that_does_not_fit_can_still_be_chosen_but_is_marked_and_left_to_automatic_device(db):
    svc.record_hardware(db, cpu_box(cpus=4, ram_gb=4), pyannote=False)
    chosen = svc.save_selection(db, "large-v3")
    assert chosen["fits"] is False and chosen["device"] == "auto" and chosen["compute_type"] == "int8"


def test_choosing_before_any_worker_report_keeps_the_model_and_defaults_the_rest(db):
    assert svc.save_selection(db, "small") == {"model": "small", "device": "auto", "compute_type": "int8", "fits": None}


def test_an_unknown_model_is_refused(db):
    with pytest.raises(InvalidInput):
        svc.save_selection(db, "gpt-4")


def test_pyannote_on_the_same_gpu_is_taken_into_account(db):
    svc.record_hardware(db, gpu_box(4), pyannote=True)
    view = svc.view(db, get_settings(), cached=lambda m: False)
    assert view["recommended"] == "large-v3-turbo"
    svc.record_hardware(db, gpu_box(4), pyannote=False)
    assert svc.view(db, get_settings(), cached=lambda m: False)["recommended"] == "large-v3"


def test_the_view_flags_the_first_run_and_the_cache(db):
    svc.record_hardware(db, cpu_box(), pyannote=False)
    v = svc.view(db, get_settings(), cached=lambda m: m == "small")
    assert v["needs_choice"] is True and v["selected"] is None
    assert {m["id"]: m["cached"] for m in v["models"]}["small"] is True
    svc.save_selection(db, "small")
    assert svc.view(db, get_settings(), cached=lambda m: False)["needs_choice"] is False


def test_without_a_report_the_view_has_no_recommendation_and_does_not_nag(db):
    v = svc.view(db, get_settings(), cached=lambda m: False)
    assert v["hardware"] is None and v["recommended"] is None and v["needs_choice"] is False


# --- worker memakai pilihan --------------------------------------------------------------------------------

def test_the_recogniser_reloads_only_when_the_configuration_changes():
    built = []

    def factory(name, device, compute):
        built.append((name, device, compute))
        return SimpleNamespace(transcribe=lambda *a, **k: (iter(()), SimpleNamespace(duration=1.0, language="id")), detect_language=lambda **k: ("id", 1.0, [("id", 1.0)]))

    asr = FasterWhisperASR("small", "cpu", "int8", "id", model_factory=factory)
    asr.transcribe(Path("a.wav"), None)
    asr.configure("small", "cpu", "int8")  # sama: tak dimuat ulang
    asr.transcribe(Path("a.wav"), None)
    asr.configure("medium", "cpu", "int8")
    asr.transcribe(Path("a.wav"), None)
    assert built == [("small", "cpu", "int8"), ("medium", "cpu", "int8")]


def test_the_transcribe_stage_applies_the_effective_configuration(db, meeting_with_audio):
    from metups.pipeline.jobs import enqueue, run_job
    from metups.pipeline.stages import default_stages
    from metups.providers import Providers
    from metups.providers.fakes import FakeDiarizer

    class Recording(FakeASR):
        def __init__(self):
            super().__init__([])
            self.configured = []

        def configure(self, model, device, compute_type):
            self.configured.append((model, device, compute_type))

    svc.record_hardware(db, gpu_box(24), pyannote=False)
    svc.save_selection(db, "large-v3")
    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    asr = Recording()
    run_job(db, job, default_stages()[:2], providers=Providers(asr=asr, diarizer=FakeDiarizer([])))
    assert asr.configured == [("large-v3", "cuda", "float16")]


# --- unduhan -----------------------------------------------------------------------------------------------

def test_a_download_request_becomes_done_when_the_worker_has_fetched_the_model(db):
    seen = []
    svc.request_download(db, "small")
    assert svc.download_state(db)["state"] == "requested"
    assert svc.run_pending_download(db, lambda m: seen.append(m) or "/cache/small") is True
    assert seen == ["small"] and svc.download_state(db) == {"model": "small", "state": "done", "error": None}
    assert svc.run_pending_download(db, lambda m: seen.append(m)) is False  # tak ada yang menunggu


def test_a_failed_download_records_a_plain_error_and_can_be_retried(db):
    def boom(model):
        raise OSError("jaringan putus")

    svc.request_download(db, "medium")
    svc.run_pending_download(db, boom)
    state = svc.download_state(db)
    assert state["state"] == "failed" and "jaringan putus" in state["error"]
    svc.request_download(db, "medium")  # coba lagi diperbolehkan setelah gagal
    assert svc.download_state(db)["state"] == "requested"


def test_a_second_request_while_one_runs_is_refused_and_unknown_models_too(db):
    svc.request_download(db, "small")
    with pytest.raises(Conflict):
        svc.request_download(db, "medium")
    with pytest.raises(InvalidInput):
        svc.request_download(db, "nonsense")


# --- API ------------------------------------------------------------------------------------------------------

@pytest.fixture
def api(client, admin, db, monkeypatch):
    monkeypatch.setattr("metups.services.asr_settings.model_cached", lambda model: model == "small")
    svc.record_hardware(db, cpu_box(), pyannote=False)
    db.commit()
    return as_user(client, admin)


def test_members_cannot_use_the_asr_endpoints(client, member, api):
    c = as_user(client, member)
    assert c.get("/api/admin/asr").status_code == 403
    assert c.put("/api/admin/asr", json={"model": "small"}, headers=csrf_headers(c)).status_code == 403
    assert c.post("/api/admin/asr/download", json={"model": "small"}, headers=csrf_headers(c)).status_code == 403


def test_the_admin_sees_hardware_models_recommendation_and_cache(api):
    r = api.get("/api/admin/asr").json()
    assert r["hardware"]["cpu_count"] == 12 and r["recommended"] == "large-v3-turbo" and r["needs_choice"] is True
    assert r["providers_mode"] == "demo"
    by_id = {m["id"]: m for m in r["models"]}
    assert by_id["small"]["cached"] is True and by_id["medium"]["cached"] is False
    assert [m["id"] for m in r["models"] if m["recommended"]] == ["large-v3-turbo"]


def test_choosing_a_model_over_the_api_is_saved_and_needs_csrf(api):
    assert api.put("/api/admin/asr", json={"model": "small"}).status_code == 403  # tanpa CSRF
    r = api.put("/api/admin/asr", json={"model": "small"}, headers=csrf_headers(api))
    assert r.status_code == 200 and r.json()["selected"]["model"] == "small" and r.json()["needs_choice"] is False
    assert api.put("/api/admin/asr", json={"model": "nonsense"}, headers=csrf_headers(api)).status_code == 422


def test_the_download_button_requests_and_reports(api):
    r = api.post("/api/admin/asr/download", json={"model": "medium"}, headers=csrf_headers(api))
    assert r.status_code == 202 and r.json()["download"] == {"model": "medium", "state": "requested", "error": None}
    assert api.get("/api/admin/asr").json()["download"]["state"] == "requested"
    assert api.post("/api/admin/asr/download", json={"model": "small"}, headers=csrf_headers(api)).status_code == 409


# --- worker dan CLI --------------------------------------------------------------------------------------------

def test_the_worker_reports_its_hardware_and_serves_download_requests(db_factory, monkeypatch):
    from metups import worker

    # sesi bebas dengan commit sungguhan: pekerjaan worker berjalan di sesinya sendiri, terpisah dari sesi tes berlapis savepoint
    monkeypatch.setattr("metups.services.hardware.detect", lambda: gpu_box())
    worker.report_hardware(db_factory)
    reader = db_factory()
    assert svc.load_hardware(reader)[0] == gpu_box()
    svc.request_download(reader, "small")
    reader.commit()
    assert worker.service_downloads(db_factory, lambda m: "/cache") is True
    assert svc.download_state(db_factory())["state"] == "done"
    assert worker.service_downloads(db_factory, lambda m: "/cache") is False


def test_a_download_in_progress_reports_how_much_has_arrived(db):
    svc.request_download(db, "medium")
    svc._put(db, svc.DOWNLOAD_KEY, {"model": "medium", "state": "downloading", "error": None})
    v = svc.view(db, get_settings(), cached=lambda m: False, cache_size=lambda m: 321)
    assert v["download"]["progress_mb"] == 321


def test_the_cli_prints_the_recommendation_and_can_apply_it(db, monkeypatch, capsys):
    from metups.cli import main as cli_main

    monkeypatch.setattr("metups.services.hardware.detect", lambda: cpu_box(cpus=12, ram_gb=16))
    assert cli_main(["recommend-asr"], session=db) == 0
    out = capsys.readouterr().out
    assert "12 CPU" in out and "large-v3-turbo" in out and "Direkomendasikan: large-v3-turbo" in out
    assert svc.get_selection(db) is None  # tanpa --apply hanya mencetak
    assert cli_main(["recommend-asr", "--apply"], session=db) == 0
    assert svc.get_selection(db)["model"] == "large-v3-turbo"
    assert svc.load_hardware(db)[0] is not None


def test_the_cli_says_so_when_nothing_fits(db, monkeypatch, capsys):
    from metups.cli import main as cli_main

    monkeypatch.setattr("metups.services.hardware.detect", lambda: cpu_box(cpus=2, ram_gb=0.5))
    assert cli_main(["recommend-asr", "--apply"], session=db) == 1
    assert "tidak ada" in capsys.readouterr().out.lower() and svc.get_selection(db) is None


# --- .env yang diubah menimpa pilihan lama di layar ------------------------------------------------------------------

def test_changing_the_env_choice_overrides_an_older_choice_made_in_the_ui(db, monkeypatch):
    svc.save_selection(db, "small")
    assert svc.reconcile_env(db, get_settings()) is False  # pertama kali: hanya mencatat env, pilihan layar tetap
    assert svc.reconcile_env(db, get_settings()) is False  # env sama: pilihan layar tetap
    assert svc.get_selection(db)["model"] == "small"
    monkeypatch.setenv("ASR_MODEL", "medium")  # skrip pemasangan menulis .env baru dan worker dibuat ulang
    get_settings.cache_clear()
    assert svc.reconcile_env(db, get_settings()) is True
    assert svc.get_selection(db) is None and svc.effective(db, get_settings())[0] == "medium"


def test_a_choice_made_after_the_env_change_sticks_until_the_env_changes_again(db, monkeypatch):
    svc.reconcile_env(db, get_settings())
    monkeypatch.setenv("ASR_MODEL", "base")
    get_settings.cache_clear()
    svc.reconcile_env(db, get_settings())
    svc.save_selection(db, "small")
    assert svc.reconcile_env(db, get_settings()) is False and svc.get_selection(db)["model"] == "small"


def test_the_download_command_fetches_the_chosen_model_and_reports(db, monkeypatch, capsys):
    from metups.cli import main as cli_main

    fetched = []
    monkeypatch.setattr("metups.services.asr_settings.model_cached", lambda m: False)  # cache laptop pengembang tak boleh memengaruhi tes
    monkeypatch.setattr("metups.services.asr_settings.download_files", lambda m: fetched.append(m) or f"/cache/{m}")
    assert cli_main(["download-asr", "--model", "small"], session=db) == 0
    assert fetched == ["small"] and "small" in capsys.readouterr().out
    assert cli_main(["download-asr"], session=db) == 0 and fetched[-1] == get_settings().asr_model  # tanpa --model: yang berlaku sekarang
    assert cli_main(["download-asr", "--model", "gpt-4"], session=db) == 2


def test_a_failing_download_exits_non_zero_with_the_reason(db, monkeypatch, capsys):
    from metups.cli import main as cli_main

    def boom(model):
        raise OSError("jaringan putus")

    monkeypatch.setattr("metups.services.asr_settings.model_cached", lambda m: False)
    monkeypatch.setattr("metups.services.asr_settings.download_files", boom)
    assert cli_main(["download-asr", "--model", "small"], session=db) == 1
    assert "jaringan putus" in capsys.readouterr().err


# --- modelnya sudah ada: jangan diunduh ulang -------------------------------------------------------------------------

import sys
import types
from pathlib import Path


def _model_dir(root: Path, repo: str, *, weights=True) -> Path:
    snap = root / ("models--" + repo.replace("/", "--")) / "snapshots" / "abc123"
    snap.mkdir(parents=True)
    (snap / "config.json").write_text("{}", encoding="utf-8")
    if weights:
        (snap / "model.bin").write_bytes(b"w" * 10)
    (root / ("models--" + repo.replace("/", "--")) / "refs").mkdir()
    (root / ("models--" + repo.replace("/", "--")) / "refs" / "main").write_text("abc123", encoding="utf-8")
    return snap


def test_seed_from_copies_the_model_folder_from_another_cache_and_nothing_else(tmp_path):
    seed, cache = tmp_path / "seed", tmp_path / "cache"
    seed.mkdir()
    cache.mkdir()
    _model_dir(seed, "mobiuslabsgmbh/faster-whisper-large-v3-turbo")
    _model_dir(seed, "Systran/faster-whisper-tiny")
    assert svc.seed_from("large-v3-turbo", seed, cache) is True
    assert (cache / "models--mobiuslabsgmbh--faster-whisper-large-v3-turbo" / "snapshots" / "abc123" / "model.bin").read_bytes() == b"w" * 10
    assert (cache / "models--mobiuslabsgmbh--faster-whisper-large-v3-turbo" / "refs" / "main").read_text(encoding="utf-8") == "abc123"
    assert not (cache / "models--Systran--faster-whisper-tiny").exists()  # hanya model yang diminta
    assert not (cache / "models--mobiuslabsgmbh--faster-whisper-large-v3-turbo" / "blobs").exists()  # berkas di snapshot disalin utuh; blobs (dan sisa .incomplete) tak ikut
    assert svc.seed_from("small", seed, cache) is False  # tak ada di sumber: tak ada yang disalin


def _fake_faster_whisper(monkeypatch, *, cached: bool):
    calls = []

    def download_model(model, local_files_only=False, **_):
        calls.append(("local" if local_files_only else "network", model))
        if local_files_only and not cached:
            raise OSError("belum ada")
        return f"/cache/{model}"

    pkg = types.ModuleType("faster_whisper")
    utils = types.ModuleType("faster_whisper.utils")
    utils.download_model = download_model
    monkeypatch.setitem(sys.modules, "faster_whisper", pkg)
    monkeypatch.setitem(sys.modules, "faster_whisper.utils", utils)
    return calls


def test_a_model_already_in_the_cache_is_not_downloaded_again(monkeypatch):
    calls = _fake_faster_whisper(monkeypatch, cached=True)
    assert svc.download_files("small") == "/cache/small"
    assert calls == [("local", "small")]  # tanpa jaringan sama sekali


def test_a_missing_model_is_downloaded_after_the_local_check_fails(monkeypatch):
    calls = _fake_faster_whisper(monkeypatch, cached=False)
    svc.download_files("small")
    assert calls == [("local", "small"), ("network", "small")]


def test_a_seeded_model_counts_as_cached_so_nothing_is_downloaded(monkeypatch, tmp_path):
    seed, cache = tmp_path / "seed", tmp_path / "cache"
    seed.mkdir()
    cache.mkdir()
    _model_dir(seed, "Systran/faster-whisper-small")
    monkeypatch.setattr("huggingface_hub.constants.HF_HUB_CACHE", str(cache))
    seen = []

    def download_model(model, local_files_only=False, **_):
        seen.append(local_files_only)
        if not (cache / "models--Systran--faster-whisper-small" / "snapshots" / "abc123" / "model.bin").exists():
            raise OSError("belum ada")
        return "/cache/small"

    pkg = types.ModuleType("faster_whisper")
    utils = types.ModuleType("faster_whisper.utils")
    utils.download_model = download_model
    monkeypatch.setitem(sys.modules, "faster_whisper", pkg)
    monkeypatch.setitem(sys.modules, "faster_whisper.utils", utils)
    assert svc.download_files("small", seed_dir=seed) == "/cache/small"
    assert seen == [True, True] or seen == [True]  # hanya pemeriksaan lokal; tak pernah jaringan
    assert False not in seen


def test_the_download_command_says_when_nothing_needs_downloading_and_passes_the_seed(db, monkeypatch, capsys, tmp_path):
    from metups.cli import main as cli_main

    monkeypatch.setattr("metups.services.asr_settings.model_cached", lambda m: True)
    monkeypatch.setattr("metups.services.asr_settings.download_files", lambda *a, **k: (_ for _ in ()).throw(AssertionError("tak boleh mengunduh")))
    assert cli_main(["download-asr", "--model", "small"], session=db) == 0
    assert "sudah ada" in capsys.readouterr().out.lower()
    got = {}
    monkeypatch.setattr("metups.services.asr_settings.model_cached", lambda m: False)
    monkeypatch.setattr("metups.services.asr_settings.download_files", lambda m, seed_dir=None: got.update(m=m, seed=seed_dir) or "/cache")
    assert cli_main(["download-asr", "--model", "small", "--seed", str(tmp_path)], session=db) == 0
    assert got == {"m": "small", "seed": tmp_path}
