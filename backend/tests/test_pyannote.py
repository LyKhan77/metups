import logging
from pathlib import Path
from types import SimpleNamespace

import pytest

from metups.config import Settings
from metups.providers import LazyProviders, build_providers
from metups.providers import pyannote as pyannote_mod
from metups.providers.base import Turn
from metups.providers.diarization import SingleSpeakerDiarizer
from metups.providers.pyannote import PyannoteDiarizer, PyannoteEmbedder

WAV = Path("audio.wav")


class FakeAnnotation:
    """Bentuk `Annotation` pyannote.core: itertracks(yield_label=True) menghasilkan (segmen, trek, label)."""

    def __init__(self, tracks):
        self.tracks = tracks

    def itertracks(self, yield_label=False):
        for start, end, label in self.tracks:
            yield SimpleNamespace(start=start, end=end), "_", label


class PairAnnotation:
    """Bentuk yang dipakai README pyannote 4: iterasi langsung menghasilkan (segmen, label)."""

    def __init__(self, tracks):
        self.tracks = tracks

    def __iter__(self):
        for start, end, label in self.tracks:
            yield SimpleNamespace(start=start, end=end), label


class FakePipeline:
    def __init__(self, result):
        self.result, self.calls, self.moved_to = result, [], None

    def __call__(self, audio):
        self.calls.append(audio)
        return self.result

    def to(self, device):
        self.moved_to = device
        return self


@pytest.fixture
def backend(monkeypatch):
    """Mengganti semua jahitan ke torch dan pyannote dengan tiruan; mencatat pemanggilannya."""
    state = SimpleNamespace(pipelines=[], inferences=[], cuda=False)
    monkeypatch.setattr(pyannote_mod, "_waveform", lambda wav: {"waveform": f"wf:{wav}", "sample_rate": 16000})
    monkeypatch.setattr(pyannote_mod, "_cuda_available", lambda: state.cuda)
    monkeypatch.setattr(pyannote_mod, "_segment", lambda start, end: (start, end))
    monkeypatch.setattr(pyannote_mod, "_load_pipeline", lambda model, token, device: (state.pipelines.append((model, token, device)), state.pipeline)[1])
    monkeypatch.setattr(pyannote_mod, "_load_inference", lambda model, token, device: (state.inferences.append((model, token, device)), state.inference)[1])
    return state


# --- PyannoteDiarizer ---------------------------------------------------------------------------

def test_turns_are_mapped_rounded_and_sorted_by_start(backend):
    backend.pipeline = FakePipeline(FakeAnnotation([(5.004, 9.996, "SPEAKER_01"), (0.0, 4.5, "SPEAKER_00")]))
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == [Turn(0.0, 4.5, "SPEAKER_00"), Turn(5.0, 10.0, "SPEAKER_01")]


def test_the_exclusive_diarization_is_preferred_for_aligning_with_a_transcript(backend):
    output = SimpleNamespace(
        speaker_diarization=FakeAnnotation([(0.0, 6.0, "SPEAKER_00"), (4.0, 8.0, "SPEAKER_01")]),  # tumpang tindih
        exclusive_speaker_diarization=FakeAnnotation([(0.0, 4.0, "SPEAKER_00"), (4.0, 8.0, "SPEAKER_01")]),
    )
    backend.pipeline = FakePipeline(output)
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == [Turn(0.0, 4.0, "SPEAKER_00"), Turn(4.0, 8.0, "SPEAKER_01")]


def test_the_plain_speaker_diarization_is_used_when_there_is_no_exclusive_one(backend):
    backend.pipeline = FakePipeline(SimpleNamespace(speaker_diarization=FakeAnnotation([(0.0, 2.0, "A")])))
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == [Turn(0.0, 2.0, "A")]


def test_an_older_pipeline_that_returns_the_annotation_itself_still_works(backend):
    backend.pipeline = FakePipeline(FakeAnnotation([(0.0, 2.0, "A")]))
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == [Turn(0.0, 2.0, "A")]


def test_the_iteration_style_of_pyannote_4_is_understood(backend):
    backend.pipeline = FakePipeline(SimpleNamespace(speaker_diarization=PairAnnotation([(1.0, 3.0, "A"), (3.0, 4.0, "B")])))
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == [Turn(1.0, 3.0, "A"), Turn(3.0, 4.0, "B")]


def test_silence_gives_no_turns(backend):
    backend.pipeline = FakePipeline(SimpleNamespace(speaker_diarization=FakeAnnotation([])))
    assert PyannoteDiarizer("tok", "cpu").diarize(WAV) == []


def test_the_pipeline_is_loaded_lazily_once_with_the_token_and_gets_the_decoded_audio(backend):
    backend.pipeline = FakePipeline(SimpleNamespace(speaker_diarization=FakeAnnotation([])))
    d = PyannoteDiarizer("rahasia", "cpu", model="pyannote/uji")
    assert backend.pipelines == []  # membuat penyedia tak memuat model
    d.diarize(WAV)
    d.diarize(WAV)
    assert backend.pipelines == [("pyannote/uji", "rahasia", "cpu")]
    assert backend.pipeline.calls == [{"waveform": "wf:audio.wav", "sample_rate": 16000}] * 2  # tanpa torchcodec: audio dikirim sebagai kamus


def test_auto_device_picks_cuda_only_when_it_exists(backend):
    backend.pipeline = FakePipeline(SimpleNamespace(speaker_diarization=FakeAnnotation([])))
    PyannoteDiarizer("t", "auto").diarize(WAV)
    backend.cuda = True
    PyannoteDiarizer("t", "auto").diarize(WAV)
    assert [p[2] for p in backend.pipelines] == ["cpu", "cuda"]


def test_a_missing_package_says_how_to_install_it(monkeypatch):
    monkeypatch.setattr(pyannote_mod, "_cuda_available", lambda: False)
    monkeypatch.setattr(pyannote_mod, "_waveform", lambda wav: {})
    real_load = pyannote_mod._load_pipeline

    def no_package(*a, **k):
        import builtins

        orig = builtins.__import__

        def blocked(name, *args, **kw):
            if name.startswith("pyannote"):
                raise ImportError("no module")
            return orig(name, *args, **kw)

        monkeypatch.setattr(builtins, "__import__", blocked)
        return real_load(*a, **k)

    monkeypatch.setattr(pyannote_mod, "_load_pipeline", no_package)
    with pytest.raises(RuntimeError, match=r"pyannote\.audio.*extra `pyannote`"):
        PyannoteDiarizer("t", "cpu").diarize(WAV)


def test_a_model_whose_terms_were_not_accepted_explains_what_to_do_without_leaking_the_token(backend, monkeypatch):
    class GatedRepoError(Exception):
        pass

    def refuse(model, token, device):
        raise GatedRepoError(f"403 Client Error. Cannot access gated repo {model}. token={token}")

    monkeypatch.setattr(pyannote_mod, "_load_pipeline", refuse)
    with pytest.raises(RuntimeError) as err:
        PyannoteDiarizer("hf_rahasiabanget", "cpu").diarize(WAV)
    text = str(err.value)
    assert "setujui" in text.lower() and "hf.co/pyannote/speaker-diarization-community-1" in text and "HF_TOKEN" in text
    assert "hf_rahasiabanget" not in text
    assert err.value.__cause__ is None  # galat asli memuat token; jangan dirantai ke jejak yang dicetak ke log


# --- PyannoteEmbedder ---------------------------------------------------------------------------

class FakeInference:
    def __init__(self, vector):
        self.vector, self.calls = vector, []

    def crop(self, audio, segment):
        self.calls.append((audio, segment))
        return self.vector


def test_an_embedding_is_a_flat_list_of_floats_for_the_requested_window(backend):
    np = pytest.importorskip("numpy")
    backend.inference = FakeInference(np.array([[0.5, -1.5, 2.0]], dtype="float32"))
    out = PyannoteEmbedder("tok", "cpu").embed(WAV, 1.25, 4.5)
    assert out == [0.5, -1.5, 2.0] and all(type(x) is float for x in out)
    assert backend.inference.calls == [({"waveform": "wf:audio.wav", "sample_rate": 16000}, (1.25, 4.5))]


def test_the_embedding_model_is_loaded_lazily_once(backend):
    backend.inference = FakeInference([0.1, 0.2])
    e = PyannoteEmbedder("tok", "cpu", model="pyannote/uji-suara")
    assert backend.inferences == []
    e.embed(WAV, 0, 2)
    e.embed(WAV, 2, 4)
    assert backend.inferences == [("pyannote/uji-suara", "tok", "cpu")]


@pytest.mark.parametrize("start,end", [(3.0, 3.0), (4.0, 2.0), (-1.0, 2.0)])
def test_an_empty_or_backwards_window_is_refused_before_loading_anything(backend, start, end):
    with pytest.raises(ValueError):
        PyannoteEmbedder("tok", "cpu").embed(WAV, start, end)
    assert backend.inferences == []


def test_the_audio_file_is_decoded_once_however_many_windows_are_embedded(backend, monkeypatch, tmp_path):
    wav = tmp_path / "a.wav"
    wav.write_bytes(b"RIFF")
    loads = []
    monkeypatch.setattr(pyannote_mod, "_waveform", lambda p: (loads.append(p), {"waveform": "w", "sample_rate": 16000})[1])
    backend.inference = FakeInference([0.1, 0.2])
    e = PyannoteEmbedder("tok", "cpu")
    for i in range(5):
        e.embed(wav, i, i + 1.5)
    assert len(loads) == 1  # 3 jam audio = ±700 MB float32; membacanya per segmen membuat identifikasi tak terpakai
    wav.write_bytes(b"RIFF-berubah")
    e.embed(wav, 0, 2)
    assert len(loads) == 2  # berkas yang berubah dibaca ulang


class FlakyInference:
    """Pada GPU sungguhan, satu panggilan sesekali mengembalikan NaN lalu panggilan sama berikutnya benar (diamati di RTX 3050)."""

    def __init__(self, *answers):
        self.answers, self.calls = list(answers), 0

    def crop(self, audio, segment):
        self.calls += 1
        return self.answers.pop(0)


def test_an_embedding_with_non_finite_numbers_is_refused_when_it_stays_broken(backend):
    backend.inference = FlakyInference([float("nan"), 1.0], [float("nan"), 1.0], [0.5, 0.5])
    with pytest.raises(RuntimeError, match="tidak valid"):
        PyannoteEmbedder("tok", "cpu").embed(WAV, 0, 2)
    assert backend.inference.calls == 2  # satu ulangan, bukan tanpa batas


def test_a_one_off_non_finite_result_is_retried_once_and_logged(backend, caplog):
    backend.inference = FlakyInference([float("nan"), float("nan")], [0.25, 0.75])
    with caplog.at_level(logging.WARNING):
        assert PyannoteEmbedder("tok", "cpu").embed(WAV, 0, 2) == [0.25, 0.75]
    assert backend.inference.calls == 2
    assert any("mengulang" in r.message for r in caplog.records)


def test_an_empty_embedding_is_refused_too(backend):
    backend.inference = FlakyInference([], [])
    with pytest.raises(RuntimeError, match="tidak valid"):
        PyannoteEmbedder("tok", "cpu").embed(WAV, 0, 2)


# --- build_providers ------------------------------------------------------------------------------

def real(**kw) -> Settings:
    return Settings(_env_file=None, secret_key="x" * 32, providers_mode="real", **kw)


def test_with_a_token_and_the_package_real_mode_uses_pyannote_for_diarization_and_voices(monkeypatch):
    monkeypatch.setattr(pyannote_mod, "available", lambda: True)
    p = build_providers(real(hf_token="hf_x", asr_device="cuda"))
    assert isinstance(p.diarizer, PyannoteDiarizer) and isinstance(p.embedder, PyannoteEmbedder)
    assert (p.diarizer.device, p.embedder.device) == ("cuda", "cuda")


def test_with_a_token_but_no_package_it_falls_back_to_one_speaker_and_says_why(monkeypatch, caplog):
    monkeypatch.setattr(pyannote_mod, "available", lambda: False)
    with caplog.at_level(logging.WARNING):
        p = build_providers(real(hf_token="hf_x"))
    assert isinstance(p.diarizer, SingleSpeakerDiarizer) and p.embedder is None
    assert any("pyannote" in r.message and "hf_x" not in r.message for r in caplog.records)


def test_without_a_token_pyannote_is_not_even_considered(monkeypatch):
    monkeypatch.setattr(pyannote_mod, "available", lambda: pytest.fail("tak boleh dicek"))
    p = build_providers(real(hf_token=""))
    assert isinstance(p.diarizer, SingleSpeakerDiarizer) and p.embedder is None


def test_lazy_real_providers_hand_out_the_voice_recogniser_when_pyannote_is_set_up(monkeypatch):
    monkeypatch.setattr(pyannote_mod, "available", lambda: True)
    assert isinstance(LazyProviders(real(hf_token="hf_x")).embedder, PyannoteEmbedder)
