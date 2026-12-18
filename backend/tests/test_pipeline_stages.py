import json
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import select

from metups.config import get_settings
from metups.db.models import Job
from metups.pipeline.jobs import claim_next, enqueue, run_job
from metups.pipeline.stages import ConvertStage, StageContext, default_stages
from metups.services.meetings import create_meeting

FIXTURES = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    info = json.loads(out)
    audio = next(s for s in info["streams"] if s["codec_type"] == "audio")
    return {"rate": int(audio["sample_rate"]), "channels": audio["channels"], "codec": audio["codec_name"], "duration": float(info["format"]["duration"])}


@pytest.fixture
def meeting_with_audio(db, member, data_dir):
    """Rapat yang audionya sudah 'diunggah' ke folder data, seperti hasil S3.1."""
    def make(source: Path = FIXTURES / "tiny.wav"):
        m = create_meeting(db, member, "Rapat convert", NOW, [])
        target = data_dir / "audio" / str(m.id) / "original.bin"
        target.parent.mkdir(parents=True)
        shutil.copy(source, target)
        m.audio_path = target.relative_to(data_dir).as_posix()
        m.status = "queued"
        db.commit()
        return m
    return make


def ctx_for(db, meeting, data_dir) -> StageContext:
    workdir = data_dir / "work" / str(meeting.id)
    workdir.mkdir(parents=True, exist_ok=True)
    return StageContext(db=db, meeting=meeting, workdir=workdir, settings=get_settings())


def test_convert_stage_metadata():
    s = ConvertStage()
    assert (s.name, s.max_attempts) == ("convert", 3)


def test_convert_writes_16khz_mono_pcm_wav(db, meeting_with_audio, data_dir):
    m = meeting_with_audio()
    ctx = ctx_for(db, m, data_dir)
    ConvertStage().run(ctx)
    info = probe(ctx.workdir / "audio.wav")
    assert (info["rate"], info["channels"], info["codec"]) == (16000, 1, "pcm_s16le")
    assert info["duration"] == pytest.approx(0.5, abs=0.05)


def test_convert_downmixes_and_resamples_other_formats(db, meeting_with_audio, data_dir, tmp_path):
    stereo = tmp_path / "stereo44.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ac", "2", "-ar", "44100", str(stereo)], check=True)
    m = meeting_with_audio(stereo)
    ctx = ctx_for(db, m, data_dir)
    ConvertStage().run(ctx)
    info = probe(ctx.workdir / "audio.wav")
    assert (info["rate"], info["channels"]) == (16000, 1) and info["duration"] == pytest.approx(1.0, abs=0.05)


def test_convert_is_idempotent_and_leaves_no_temp_file(db, meeting_with_audio, data_dir):
    m = meeting_with_audio()
    ctx = ctx_for(db, m, data_dir)
    ConvertStage().run(ctx)
    ConvertStage().run(ctx)
    assert sorted(p.name for p in ctx.workdir.iterdir()) == ["audio.wav"]


def test_convert_fails_clearly_when_the_audio_file_is_gone(db, meeting_with_audio, data_dir):
    m = meeting_with_audio()
    (data_dir / m.audio_path).unlink()
    with pytest.raises(FileNotFoundError, match="audio"):
        ConvertStage().run(ctx_for(db, m, data_dir))


def test_convert_fails_clearly_when_the_meeting_has_no_audio(db, member, data_dir):
    m = create_meeting(db, member, "Tanpa audio", NOW, [])
    with pytest.raises(FileNotFoundError, match="audio"):
        ConvertStage().run(ctx_for(db, m, data_dir))


def test_convert_reports_ffmpeg_trouble_for_undecodable_input(db, meeting_with_audio, data_dir):
    m = meeting_with_audio(FIXTURES / "notaudio.txt")
    with pytest.raises(RuntimeError, match="ffmpeg"):
        ConvertStage().run(ctx_for(db, m, data_dir))


def test_a_queued_upload_runs_through_convert_and_finishes(db, meeting_with_audio, data_dir):
    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    run_job(db, job, [ConvertStage()])
    assert (job.state, job.progress, m.status) == ("done", 1.0, "done")


def test_a_corrupt_upload_fails_the_job_with_a_message_and_keeps_the_meeting_readable(db, meeting_with_audio, data_dir):
    m = meeting_with_audio(FIXTURES / "notaudio.txt")
    job = enqueue(db, m.id)
    db.commit()
    run_job(db, job, default_stages())
    assert job.state == "failed" and job.attempts == 3 and "convert" in job.error and m.status == "failed"


# ===================== S4.1: transcribe, diarize, align (penyedia palsu) =====================

from metups.config import Settings  # noqa: E402
from metups.db.models import Segment, SpeakerCluster  # noqa: E402
from metups.providers import LazyProviders, Providers, build_providers  # noqa: E402
from metups.providers.base import AsrSegment, Turn  # noqa: E402
from metups.providers.fakes import FakeASR, FakeDiarizer  # noqa: E402


def run_with(db, meeting_with_audio, asr, turns, language=None):
    m = meeting_with_audio()
    m.language = language
    job = enqueue(db, m.id)
    db.commit()
    fake_asr, fake_diar = FakeASR(asr), FakeDiarizer(turns)
    run_job(db, job, default_stages()[:5], providers=Providers(asr=fake_asr, diarizer=fake_diar))  # sampai identify; rekap diuji di test_summary
    return m, job, fake_asr


def rows(db, m):
    segs = list(db.scalars(select(Segment).where(Segment.meeting_id == m.id).order_by(Segment.id)))
    clusters = {c.id: c.label for c in db.scalars(select(SpeakerCluster).where(SpeakerCluster.meeting_id == m.id))}
    return segs, clusters


def test_default_pipeline_order():
    assert [s.name for s in default_stages()] == ["convert", "transcribe", "diarize", "align", "identify", "embed", "summarize"]
    assert [s.max_attempts for s in default_stages()] == [3, 3, 3, 3, 3, 3, 2]  # tahap LLM: dua percobaan


def test_silence_only_audio_completes_with_no_segments(db, meeting_with_audio):
    m, job, _ = run_with(db, meeting_with_audio, asr=[], turns=[])
    segs, clusters = rows(db, m)
    assert (segs, clusters) == ([], {}) and job.state == "done" and m.status == "done"


def test_single_speaker_makes_one_cluster(db, meeting_with_audio):
    m, job, _ = run_with(db, meeting_with_audio, asr=[AsrSegment(0, 2, "x"), AsrSegment(2, 4, "y")], turns=[Turn(0, 4, "S")])
    segs, clusters = rows(db, m)
    assert sorted(clusters.values()) == ["Pembicara 1"] and {s.cluster_id for s in segs} == set(clusters)
    assert job.state == "done"


def test_clusters_are_numbered_by_first_appearance_not_by_provider_id(db, meeting_with_audio):
    asr = [AsrSegment(0, 2, "a"), AsrSegment(2, 4, "b"), AsrSegment(4, 6, "c")]
    turns = [Turn(0, 2, "SPEAKER_09"), Turn(2, 4, "SPEAKER_01"), Turn(4, 6, "SPEAKER_09")]
    m, _, _ = run_with(db, meeting_with_audio, asr, turns)
    segs, clusters = rows(db, m)
    assert [clusters[s.cluster_id] for s in segs] == ["Pembicara 1", "Pembicara 2", "Pembicara 1"]


def test_segments_get_ascending_ids_in_time_order_even_if_asr_returns_them_shuffled(db, meeting_with_audio):
    asr = [AsrSegment(4, 6, "c"), AsrSegment(0, 2, "a"), AsrSegment(2, 4, "b")]
    m, _, _ = run_with(db, meeting_with_audio, asr, [Turn(0, 6, "S")])
    segs, _ = rows(db, m)
    assert [s.text for s in segs] == ["a", "b", "c"] and [s.start_s for s in segs] == sorted(s.start_s for s in segs)


def test_segments_without_a_matching_speaker_stay_unassigned(db, meeting_with_audio):
    m, _, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 2, "a"), AsrSegment(10, 12, "b")], [Turn(0, 2, "S")])
    segs, clusters = rows(db, m)
    assert [s.cluster_id is None for s in segs] == [False, True] and len(clusters) == 1


def test_a_speaker_with_turns_but_no_words_gets_no_cluster(db, meeting_with_audio):
    m, _, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 2, "a")], [Turn(0, 2, "A"), Turn(2, 4, "B")])
    _, clusters = rows(db, m)
    assert list(clusters.values()) == ["Pembicara 1"]


def test_blank_and_whitespace_asr_text_is_dropped_and_text_is_trimmed(db, meeting_with_audio):
    m, _, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 1, "   "), AsrSegment(1, 2, ""), AsrSegment(2, 3, "  halo  ")], [Turn(0, 3, "S")])
    segs, _ = rows(db, m)
    assert [s.text for s in segs] == ["halo"]


def test_the_meetings_language_is_passed_to_the_asr_provider(db, meeting_with_audio):
    _, _, asr = run_with(db, meeting_with_audio, [], [], language="id")
    assert asr.languages == ["id"]
    _, _, asr2 = run_with(db, meeting_with_audio, [], [], language=None)
    assert asr2.languages == [None]


def test_the_language_the_asr_used_is_stored_apart_from_the_requested_one(db, meeting_with_audio):
    """`language` = yang diminta pengguna (null = otomatis); `detected_language` = yang dipakai Whisper, dasar bahasa rekap."""
    m, _, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 2, "hello")], [Turn(0, 2, "S")], language=None)
    assert (m.language, m.detected_language) == (None, "id")  # FakeASR menebak "id" bila tak diminta
    explicit, _, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 2, "hello")], [Turn(0, 2, "S")], language="en")
    assert (explicit.language, explicit.detected_language) == ("en", "en")


def test_a_provider_that_does_not_report_a_language_leaves_it_empty(db, meeting_with_audio):
    class Silent:
        def transcribe(self, wav, language):
            return []

    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    run_job(db, job, default_stages()[:2], providers=Providers(asr=Silent(), diarizer=FakeDiarizer([])))
    assert m.detected_language is None


def test_intermediate_results_are_kept_in_the_workdir_for_resume(db, meeting_with_audio, data_dir):
    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    stages = default_stages()
    boom = type("Boom", (), {"name": "align", "max_attempts": 1, "run": lambda self, ctx: (_ for _ in ()).throw(RuntimeError("x"))})()
    run_job(db, job, stages[:3] + [boom], providers=Providers(asr=FakeASR([AsrSegment(0, 1, "a")]), diarizer=FakeDiarizer([Turn(0, 1, "S")])))
    work = data_dir / "work" / str(m.id)
    assert {p.name for p in work.iterdir()} >= {"audio.wav", "asr.json", "turns.json"}


def test_align_is_idempotent_when_run_again(db, meeting_with_audio):
    m, job, _ = run_with(db, meeting_with_audio, [AsrSegment(0, 2, "a"), AsrSegment(2, 4, "b")], [Turn(0, 2, "A"), Turn(2, 4, "B")])
    job.stage = "align"
    job.state = "queued"
    db.commit()
    # tahap align dijalankan ulang dari berkas antara: tak boleh menggandakan baris
    from metups.pipeline.stages import AlignStage
    ctx = StageContext(db=db, meeting=m, workdir=Path(get_settings().data_dir) / "work" / str(m.id), settings=get_settings())
    ctx.workdir.mkdir(parents=True, exist_ok=True)
    (ctx.workdir / "asr.json").write_text(json.dumps([{"start_s": 0, "end_s": 2, "text": "a"}, {"start_s": 2, "end_s": 4, "text": "b"}]))
    (ctx.workdir / "turns.json").write_text(json.dumps([{"start_s": 0, "end_s": 2, "speaker": "A"}, {"start_s": 2, "end_s": 4, "speaker": "B"}]))
    AlignStage().run(ctx)
    db.commit()
    segs, clusters = rows(db, m)
    assert len(segs) == 2 and len(clusters) == 2


def test_a_failing_asr_provider_fails_the_job_with_the_stage_name_and_keeps_convert_done(db, meeting_with_audio):
    class BrokenASR:
        def transcribe(self, wav, language):
            raise RuntimeError("GPU kehabisan memori")

    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    run_job(db, job, default_stages(), providers=Providers(asr=BrokenASR(), diarizer=FakeDiarizer([])))
    assert job.state == "failed" and job.stage == "transcribe" and "GPU kehabisan memori" in job.error
    assert m.status == "failed" and rows(db, m) == ([], {})


# --- penyedia -----------------------------------------------------------------------------

def settings_with(**env) -> Settings:
    return Settings(_env_file=None, secret_key="x" * 32, **env)


def test_lazy_providers_only_fail_when_a_stage_actually_uses_them():
    lazy = LazyProviders(settings_with(providers_mode="real"))  # membangun tak boleh melempar
    with pytest.raises(RuntimeError, match="belum tersedia"):
        lazy.embedder  # pengenal suara nyata butuh pyannote; ASR dan satu-pembicara sudah ada (test_whisper.py)


def test_demo_providers_are_deterministic_and_clearly_synthetic(tmp_path):
    import math, struct, wave
    wav = tmp_path / "audio.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(b"".join(struct.pack("<h", int(3000 * math.sin(i / 20))) for i in range(16000 * 30)))
    p = build_providers(settings_with(providers_mode="demo"))
    a1, a2 = p.asr.transcribe(wav, None), p.asr.transcribe(wav, None)
    assert a1 == a2 and len(a1) >= 4 and all("(demo)" in s.text for s in a1)
    assert max(s.end_s for s in a1) <= 30.01 and all(s.start_s < s.end_s for s in a1)
    turns = p.diarizer.diarize(wav)
    assert len({t.speaker for t in turns}) == 2 and turns[0].start_s == 0


def test_whole_pipeline_with_demo_providers_on_the_tiny_fixture(db, meeting_with_audio):
    m = meeting_with_audio()
    job = enqueue(db, m.id)
    db.commit()
    run_job(db, job, default_stages(), providers=build_providers(settings_with(providers_mode="demo")))
    segs, clusters = rows(db, m)
    assert job.state == "done" and len(segs) >= 1 and len(clusters) >= 1


def test_providers_mode_defaults_to_real(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "x" * 32)
    assert Settings(_env_file=None).providers_mode == "real"
