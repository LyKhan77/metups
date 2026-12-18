import logging
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from metups.config import Settings
from metups.pipeline import cli as pipeline_cli
from metups.pipeline.align import assign_clusters
from metups.providers import LazyProviders, Providers, build_providers
from metups.providers.base import AsrSegment, Turn
from metups.providers.diarization import SingleSpeakerDiarizer
from metups.providers.fakes import FakeASR, FakeDiarizer
from metups.providers.whisper import FasterWhisperASR, pick_language

FIXTURES = Path(__file__).parent / "fixtures"
RATE = 16000


def seg(start, end, text):
    return SimpleNamespace(start=start, end=end, text=text)


class FakeModel:
    """Meniru WhisperModel: `transcribe` mengembalikan (generator lazy, info); `detect_language` membaca probabilitas per jendela dari tabel."""

    def __init__(self, segments, fail_with: Exception | None = None, duration: float = 3600.0, window_probs=None):
        self.segments = segments
        self.fail_with = fail_with
        self.duration = duration
        self.calls: list[dict] = []
        self.window_probs = window_probs or [[("id", 0.9), ("en", 0.05)]]
        self.detect_calls: list[dict] = []

    def detect_language(self, audio=None, **kwargs):
        self.detect_calls.append({"samples": len(audio), "first": float(audio[0]), **kwargs})
        probs = self.window_probs[min(len(self.detect_calls) - 1, len(self.window_probs) - 1)]
        return probs[0][0], probs[0][1], probs

    def transcribe(self, audio, **kwargs):
        self.calls.append({"audio": audio, **kwargs})

        def generate():
            if self.fail_with:
                raise self.fail_with  # galat CTranslate2 baru muncul saat generator dibaca
            yield from self.segments

        return generate(), SimpleNamespace(language="id", duration=self.duration)


def asr_with(model, **kw):
    built: list[tuple] = []

    def factory(name, device, compute_type):
        built.append((name, device, compute_type))
        return model if not callable(model) else model(device)

    speech = kw.pop("speech", lambda wav: np.arange(RATE * 70, dtype="float32"))  # 70 detik ucapan; nilai = indeks sampel agar awal jendela terbaca
    asr = FasterWhisperASR(
        kw.pop("model_name", "large-v3-turbo"), kw.pop("device", "cpu"), kw.pop("compute_type", "int8"), kw.pop("language", None),
        model_factory=factory, speech_loader=speech,
    )
    return asr, built


# --- FasterWhisperASR ---------------------------------------------------------------------------

def test_segments_are_mapped_trimmed_and_rounded():
    asr, _ = asr_with(FakeModel([seg(0.004, 4.236, "  Selamat pagi semua. "), seg(4.5, 9.0, "Mari kita mulai.")]))
    assert asr.transcribe(Path("a.wav"), None) == [AsrSegment(0.0, 4.24, "Selamat pagi semua."), AsrSegment(4.5, 9.0, "Mari kita mulai.")]


def test_blank_and_zero_length_segments_are_dropped():
    asr, _ = asr_with(FakeModel([seg(0, 1, "   "), seg(1, 1, "nol"), seg(2, 1.5, "terbalik"), seg(3, 4, "ada")]))
    assert [s.text for s in asr.transcribe(Path("a.wav"), None)] == ["ada"]


def test_segments_past_the_end_of_the_audio_are_clamped_or_dropped():
    # Whisper memproses jendela 30 detik: kalimat karangan di ujung sunyi bisa berakhir melewati berkas (rapat 52: 83,08-113,06 s dari 83,76 s)
    asr, _ = asr_with(FakeModel([seg(80.0, 83.08, "ada"), seg(83.08, 113.06, "Terima kasih telah menonton."), seg(90.0, 95.0, "di luar")], duration=83.76))
    assert asr.transcribe(Path("a.wav"), None) == [AsrSegment(80.0, 83.08, "ada"), AsrSegment(83.08, 83.76, "Terima kasih telah menonton.")]


def test_the_lazy_generator_is_fully_consumed():
    asr, _ = asr_with(FakeModel([seg(i, i + 0.5, f"k{i}") for i in range(50)]))
    assert len(asr.transcribe(Path("a.wav"), None)) == 50


def test_no_speech_gives_an_empty_list():
    asr, _ = asr_with(FakeModel([]))
    assert asr.transcribe(Path("a.wav"), None) == []


def test_the_path_language_and_vad_are_passed_to_the_model():
    model = FakeModel([seg(0, 1, "x")])
    asr, _ = asr_with(model)
    asr.transcribe(Path("kerja") / "audio.wav", "id")
    call = model.calls[0]
    assert call["audio"] == str(Path("kerja") / "audio.wav") and call["language"] == "id" and call["vad_filter"] is True
    assert call["word_timestamps"] is False  # v1: tanpa cap waktu per kata


def test_language_argument_beats_the_configured_default_which_beats_auto_detect():
    model = FakeModel([seg(0, 1, "x")], window_probs=[[("en", 0.9), ("id", 0.05)]])
    asr, _ = asr_with(model, language="id")
    asr.transcribe(Path("a.wav"), "en")
    asr.transcribe(Path("a.wav"), None)
    plain, _ = asr_with(model)
    plain.transcribe(Path("a.wav"), None)
    assert [c["language"] for c in model.calls] == ["en", "id", "en"]  # yang ketiga hasil deteksi, bukan None (Whisper tak lagi menebak sendiri)


def test_the_model_is_loaded_lazily_and_only_once():
    asr, built = asr_with(FakeModel([seg(0, 1, "x")]), model_name="small", device="cpu", compute_type="int8")
    assert built == []  # membuat penyedia tak memuat model (worker start cepat, tahap lain tak menunggu)
    asr.transcribe(Path("a.wav"), None)
    asr.transcribe(Path("a.wav"), None)
    assert built == [("small", "cpu", "int8")]


def test_a_missing_package_says_how_to_install_it(monkeypatch):
    import builtins

    real_import = builtins.__import__

    def blocked(name, *a, **k):
        if name.split(".")[0] == "faster_whisper":
            raise ImportError("no module")
        return real_import(name, *a, **k)

    monkeypatch.setattr(builtins, "__import__", blocked)
    with pytest.raises(RuntimeError, match=r"faster-whisper.*extra `asr`"):
        FasterWhisperASR("tiny", "cpu", "int8", None).transcribe(Path("a.wav"), None)


@pytest.mark.parametrize("device", ["cuda", "auto"])
def test_missing_cuda_libraries_fall_back_to_cpu_once_and_stay_there(caplog, device):
    """Pada mesin tanpa pustaka CUDA, galat baru muncul saat segmen dibaca (generator lazy), bukan saat model dibuat."""
    cuda_failure = RuntimeError("Library cublas64_12.dll is not found or cannot be loaded")
    gpu, cpu = FakeModel([], fail_with=cuda_failure), FakeModel([seg(0, 2, "halo")])
    asr, built = asr_with(lambda d: cpu if d == "cpu" else gpu, device=device, compute_type="float16")
    with caplog.at_level(logging.WARNING, logger="metups.providers.whisper"):
        assert asr.transcribe(Path("a.wav"), None) == [AsrSegment(0.0, 2.0, "halo")]
        asr.transcribe(Path("a.wav"), None)
    assert [b[1] for b in built] == [device, "cpu"] and built[1][2] == "int8"  # CPU memakai int8
    assert any("CPU" in r.message for r in caplog.records)
    assert len(gpu.calls) == 1 and len(cpu.calls) == 2


def test_unrelated_errors_are_not_swallowed_by_the_cpu_fallback():
    asr, built = asr_with(FakeModel([], fail_with=ValueError("berkas rusak")), device="cuda")
    with pytest.raises(ValueError, match="berkas rusak"):
        asr.transcribe(Path("a.wav"), None)
    assert len(built) == 1


def test_a_cuda_failure_on_an_explicit_cpu_device_is_raised_not_retried_forever():
    asr, built = asr_with(FakeModel([], fail_with=RuntimeError("cublas not found")), device="cpu")
    with pytest.raises(RuntimeError, match="cublas"):
        asr.transcribe(Path("a.wav"), None)
    assert len(built) == 1


# --- deteksi bahasa: hanya Indonesia atau Inggris ----------------------------------------------

@pytest.mark.parametrize(
    "windows, expected",
    [
        ([[("ms", 0.5), ("id", 0.3), ("en", 0.2)]], "id"),  # Whisper sering menamai bahasa Indonesia "ms": bahasa lain dibuang
        ([[("en", 0.6), ("id", 0.3), ("ms", 0.1)]], "en"),
        ([[("id", 0.4), ("en", 0.3)], [("en", 0.9), ("id", 0.05)]], "en"),  # probabilitas dijumlah antarjendela: id 0,45 lawan en 1,2
        ([[("ms", 0.9), ("jw", 0.1)]], "id"),  # tak satu pun dari dua bahasa: bawaan
        ([], "id"),
        ([[("id", 0.5), ("en", 0.5)]], "id"),  # seri: bawaan
    ],
)
def test_pick_language_keeps_only_indonesian_or_english(windows, expected):
    assert pick_language(windows) == expected


def test_auto_detect_samples_up_to_three_speech_windows_spread_across_the_recording():
    model = FakeModel([seg(0, 1, "x")])
    asr, _ = asr_with(model, speech=lambda wav: np.arange(RATE * 100, dtype="float32"))
    asr.transcribe(Path("a.wav"), None)
    assert [c["samples"] for c in model.detect_calls] == [RATE * 30] * 3
    assert [c["first"] for c in model.detect_calls] == [0.0, RATE * 35.0, RATE * 70.0]  # 0, 35, 70 detik
    assert all(c["vad_filter"] is False and c["language_detection_segments"] == 1 for c in model.detect_calls)  # VAD sudah dipakai saat memuat ucapan


def test_a_short_recording_is_detected_from_the_one_window_it_has():
    model = FakeModel([seg(0, 1, "x")])
    asr, _ = asr_with(model, speech=lambda wav: np.arange(RATE * 8, dtype="float32"))
    asr.transcribe(Path("a.wav"), None)
    assert [c["samples"] for c in model.detect_calls] == [RATE * 8]


def test_the_detected_language_is_what_the_model_decodes_with_and_is_reported():
    model = FakeModel([seg(0, 1, "x")], window_probs=[[("ms", 0.5), ("en", 0.3), ("id", 0.2)]])
    asr, _ = asr_with(model)
    asr.transcribe(Path("a.wav"), None)
    assert model.calls[0]["language"] == "en" and asr.last_language == "en"


def test_an_explicit_language_skips_detection_and_is_reported():
    model = FakeModel([seg(0, 1, "x")])
    asr, _ = asr_with(model)
    asr.transcribe(Path("a.wav"), "en")
    assert model.detect_calls == [] and asr.last_language == "en"
    configured, _ = asr_with(model, language="id")
    configured.transcribe(Path("a.wav"), None)
    assert model.detect_calls == [] and configured.last_language == "id"


def test_a_recording_without_speech_falls_back_to_indonesian_without_asking_the_model():
    model = FakeModel([])
    asr, _ = asr_with(model, speech=lambda wav: np.zeros(0, dtype="float32"))
    assert asr.transcribe(Path("a.wav"), None) == []
    assert model.detect_calls == [] and model.calls[0]["language"] == "id" and asr.last_language == "id"


def test_the_cpu_fallback_does_not_detect_the_language_twice():
    cuda_failure = RuntimeError("Library cublas64_12.dll is not found or cannot be loaded")
    gpu, cpu = FakeModel([], fail_with=cuda_failure), FakeModel([seg(0, 2, "halo")], window_probs=[[("en", 0.9)]])
    asr, _ = asr_with(lambda d: cpu if d == "cpu" else gpu, device="cuda", compute_type="float16")
    asr.transcribe(Path("a.wav"), None)
    assert len(gpu.detect_calls) == 3 and len(cpu.detect_calls) == 0  # hasil deteksi dipakai ulang
    assert gpu.calls[0]["language"] == "id" and cpu.calls[0]["language"] == "id"


# --- SingleSpeakerDiarizer ---------------------------------------------------------------------

def write_wav(path: Path, seconds: float):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * int(16000 * seconds))
    return path


def test_one_turn_covers_the_whole_recording(tmp_path):
    assert SingleSpeakerDiarizer().diarize(write_wav(tmp_path / "a.wav", 3.0)) == [Turn(0.0, 3.0, "SPEAKER_00")]


def test_an_empty_recording_has_no_turn(tmp_path):
    assert SingleSpeakerDiarizer().diarize(write_wav(tmp_path / "a.wav", 0.0)) == []


def test_every_segment_lands_on_the_one_speaker(tmp_path):
    turns = SingleSpeakerDiarizer().diarize(write_wav(tmp_path / "a.wav", 20.0))
    pairs = assign_clusters([AsrSegment(0, 5, "a"), AsrSegment(5, 12, "b"), AsrSegment(19.5, 20.0, "c")], turns)
    assert {speaker for _, speaker in pairs} == {"SPEAKER_00"}


# --- build_providers mode nyata ----------------------------------------------------------------

def real(**kw) -> Settings:
    return Settings(_env_file=None, secret_key="x" * 32, providers_mode="real", **kw)


def test_real_mode_builds_whisper_from_the_settings_without_loading_it():
    p = build_providers(real(asr_model="small", asr_device="cpu", asr_compute_type="int8", asr_language="id"))
    assert isinstance(p.asr, FasterWhisperASR) and (p.asr.model, p.asr.device, p.asr.compute_type, p.asr.language) == ("small", "cpu", "int8", "id")
    assert p.asr._model is None


def test_an_empty_language_setting_means_auto_detect():
    assert build_providers(real(asr_language="")).asr.language is None
    assert build_providers(real()).asr.language is None


def test_real_mode_without_pyannote_uses_one_speaker_and_no_voice_recogniser():
    p = build_providers(real())
    assert isinstance(p.diarizer, SingleSpeakerDiarizer) and p.embedder is None and p.llm is None


def test_lazy_real_providers_give_a_clear_error_only_for_the_voice_recogniser():
    lazy = LazyProviders(real())
    assert isinstance(lazy.asr, FasterWhisperASR) and isinstance(lazy.diarizer, SingleSpeakerDiarizer)
    with pytest.raises(RuntimeError, match="belum tersedia"):
        lazy.embedder


# --- CLI ---------------------------------------------------------------------------------------

def run_cli(argv, providers):
    return pipeline_cli.main(argv, providers=providers)


def fakes():
    return Providers(
        asr=FakeASR([AsrSegment(0.0, 4.0, "Selamat pagi."), AsrSegment(4.0, 9.5, "Kita mulai rapatnya.")]),
        diarizer=FakeDiarizer([Turn(0.0, 4.0, "SPEAKER_07"), Turn(4.0, 10.0, "SPEAKER_02")]),
    )


def test_cli_prints_each_segment_with_a_numbered_speaker(capsys):
    assert run_cli([str(FIXTURES / "tiny.wav")], fakes()) == 0
    out = capsys.readouterr().out.splitlines()
    assert out == ["[00:00-00:04] Pembicara 1: Selamat pagi.", "[00:04-00:09] Pembicara 2: Kita mulai rapatnya."]


def test_cli_passes_the_language_flag_to_the_recogniser(capsys):
    providers = fakes()
    run_cli([str(FIXTURES / "tiny.wav"), "--language", "id"], providers)
    assert providers.asr.languages == ["id"]


def test_cli_with_a_missing_file_says_so_and_exits_non_zero(capsys):
    assert run_cli(["tidak-ada.wav"], fakes()) == 2
    assert "tidak ditemukan" in capsys.readouterr().err


def test_cli_with_a_file_that_is_not_audio_reports_it_without_a_traceback(capsys):
    assert run_cli([str(FIXTURES / "notaudio.txt")], fakes()) == 1
    err = capsys.readouterr().err
    assert "Gagal" in err and "Traceback" not in err


def test_cli_with_no_speech_prints_a_clear_note(capsys):
    providers = Providers(asr=FakeASR([]), diarizer=FakeDiarizer([]))
    assert run_cli([str(FIXTURES / "tiny.wav")], providers) == 0
    assert "tidak ada ucapan" in capsys.readouterr().out.lower()


def test_cli_runs_without_a_secret_key_because_it_touches_no_database_or_encryption(monkeypatch, tmp_path, capsys):
    from metups.config import get_settings

    monkeypatch.chdir(tmp_path)  # tak ada .env
    monkeypatch.delenv("SECRET_KEY", raising=False)
    monkeypatch.setenv("PROVIDERS_MODE", "demo")
    get_settings.cache_clear()
    try:
        assert pipeline_cli.main([str(FIXTURES / "tiny.wav")]) == 0
    finally:
        get_settings.cache_clear()
    assert "(demo)" in capsys.readouterr().out
