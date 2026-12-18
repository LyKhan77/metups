"""Tes yang butuh model dan perangkat nyata. Dilewati secara bawaan; jalankan dengan `pytest -m gpu tests/test_providers_gpu.py`.

Butuh berkas suara ucapan: isi METUPS_SAMPLE_WAV (jalur WAV/MP3/dll) dan, bila perlu, METUPS_SAMPLE_LANGUAGE (mis. `id`).
ASR_DEVICE (bawaan `auto`), ASR_MODEL dan ASR_COMPUTE_TYPE mengatur perangkat dan model; model diunduh pada pemakaian pertama.
"""
import os
from pathlib import Path

import pytest

from metups.media import ffmpeg_to_wav
from metups.providers import pyannote
from metups.providers.whisper import FasterWhisperASR

pytestmark = pytest.mark.gpu


@pytest.fixture
def sample_wav(tmp_path) -> Path:
    src = os.environ.get("METUPS_SAMPLE_WAV")
    if not src:
        pytest.skip("isi METUPS_SAMPLE_WAV dengan berkas suara ucapan")
    out = tmp_path / "sample.wav"
    ffmpeg_to_wav(Path(src), out)
    return out


def test_whisper_transcribes_sample(sample_wav):
    asr = FasterWhisperASR(os.environ.get("ASR_MODEL", "large-v3-turbo"), os.environ.get("ASR_DEVICE", "auto"), os.environ.get("ASR_COMPUTE_TYPE", "int8"), None)
    segments = asr.transcribe(sample_wav, os.environ.get("METUPS_SAMPLE_LANGUAGE") or None)
    assert len(segments) > 0 and all(s.end_s > s.start_s and s.text for s in segments)


@pytest.fixture
def hf_token() -> str:
    token = os.environ.get("HF_TOKEN", "")
    if not token or not pyannote.available():
        pytest.skip("butuh HF_TOKEN, persetujuan syarat model, dan extra `pyannote` (uv sync --extra pyannote)")
    return token


def test_pyannote_separates_speakers_and_embeds_a_voice(sample_wav, hf_token):
    device = os.environ.get("ASR_DEVICE", "auto")
    turns = pyannote.PyannoteDiarizer(hf_token, device).diarize(sample_wav)
    assert turns and all(t.end_s > t.start_s for t in turns)
    longest = max(turns, key=lambda t: t.end_s - t.start_s)
    vector = pyannote.PyannoteEmbedder(hf_token, device).embed(sample_wav, longest.start_s, longest.end_s)
    assert len(vector) >= 64 and any(x != 0 for x in vector)


def test_real_voices_match_the_right_speaker(sample_wav, hf_token):
    """Embedder nyata + pencocokan: jendela suara A dicocokkan ke A, bukan B. Butuh contoh dengan >= 2 pembicara."""
    from metups.voicematch import best_match

    device = os.environ.get("ASR_DEVICE", "auto")
    turns = [t for t in pyannote.PyannoteDiarizer(hf_token, device).diarize(sample_wav) if t.end_s - t.start_s >= 1.0]
    by_speaker: dict[str, list] = {}
    for t in turns:
        by_speaker.setdefault(t.speaker, []).append(t)
    speakers = sorted(by_speaker, key=lambda s: -len(by_speaker[s]))
    if len(speakers) < 2 or len(by_speaker[speakers[0]]) < 2:
        pytest.skip("contoh butuh dua pembicara, salah satunya dengan dua giliran >= 1 detik")
    a, other = by_speaker[speakers[0]], by_speaker[speakers[1]]
    embedder = pyannote.PyannoteEmbedder(hf_token, device)
    enrolled = {1: embedder.embed(sample_wav, a[0].start_s, a[0].end_s), 2: embedder.embed(sample_wav, other[0].start_s, other[0].end_s)}
    found = best_match(embedder.embed(sample_wav, a[1].start_s, a[1].end_s), enrolled)
    assert found is not None and found[0] == 1
