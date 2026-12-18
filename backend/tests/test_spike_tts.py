"""Perkakas skenario uji suara sintetis (backend/spikes/s2_tts): inti murni dan pengurutan generator dengan klien ElevenLabs palsu.
Tanpa jaringan dan tanpa kunci; butuh ffmpeg seperti tes audio lainnya."""

import io
import json
import subprocess
import sys
import wave
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "spikes" / "s2_tts"))
import generate  # noqa: E402
import tts_core as core  # noqa: E402


def wav_bytes(seconds: float, value: int = 1000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(core.SAMPLE_RATE)
        w.writeframes(int(seconds * core.SAMPLE_RATE) * value.to_bytes(2, "little", signed=True))
    return buf.getvalue()


def seconds_of(data: bytes) -> float:
    with wave.open(io.BytesIO(data)) as w:
        return w.getnframes() / w.getframerate()


SCENARIO = {
    "name": "uji",
    "speakers": ["A", "B"],
    "gap_s": 0.5,
    "lead_s": 1.0,
    "tail_silence_s": 2.0,
    "turns": [
        {"speaker": "A", "text": "Halo semuanya."},
        {"speaker": "B", "text": "Iya.", "gap_after_s": 0.1},
        {"speaker": "A", "text": "Kita mulai."},
    ],
    "enrolment": {"A": ["Satu dua tiga."]},
}


def test_the_timeline_puts_each_clip_after_the_lead_and_the_gap_of_the_previous_turn():
    spans = core.plan_timeline([2.0, 1.0, 3.0], [0.5, 0.1, 0.5], lead_s=1.0)
    assert spans == [(1.0, 3.0), (3.5, 4.5), (4.6, 7.6)]


def test_a_missing_gap_falls_back_to_the_scenario_default():
    assert core.gaps_for(SCENARIO) == [0.5, 0.1, 0.5]


def test_the_joined_audio_has_the_lead_the_clips_the_gaps_and_the_trailing_silence_exactly():
    clips = [wav_bytes(2.0), wav_bytes(1.0), wav_bytes(3.0)]
    joined, spans = core.join(SCENARIO, clips)
    assert spans == [(1.0, 3.0), (3.5, 4.5), (4.6, 7.6)]
    assert seconds_of(joined) == pytest.approx(7.6 + 2.0, abs=1 / core.SAMPLE_RATE)


def test_the_gaps_and_the_tail_are_silent_and_the_clips_are_not():
    joined, spans = core.join(SCENARIO, [wav_bytes(1.0, 3000), wav_bytes(1.0, 3000), wav_bytes(1.0, 3000)])
    with wave.open(io.BytesIO(joined)) as w:
        raw = w.readframes(w.getnframes())
    sample = lambda t: int.from_bytes(raw[int(t * core.SAMPLE_RATE) * 2 : int(t * core.SAMPLE_RATE) * 2 + 2], "little", signed=True)
    assert sample(0.5) == 0 and sample(spans[0][0] + 0.5) == 3000 and sample(spans[0][1] + 0.25) == 0 and sample(spans[-1][1] + 1.0) == 0


def test_clips_must_be_16khz_mono_16bit_like_the_app_converts_them():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(44100)
        w.writeframes(b"\x00\x00" * 100)
    with pytest.raises(ValueError, match="16 kHz mono"):
        core.join(SCENARIO, [buf.getvalue(), wav_bytes(1), wav_bytes(1)])


def test_the_clip_count_must_match_the_turn_count():
    with pytest.raises(ValueError, match="3 giliran"):
        core.join(SCENARIO, [wav_bytes(1)])


def test_truth_lists_each_turn_with_speaker_text_and_time_and_the_silent_tail():
    truth = core.truth(SCENARIO, [(1.0, 3.0), (3.5, 4.5), (4.6, 7.6)], total_s=9.6)
    assert truth["speakers"] == ["A", "B"] and truth["duration_s"] == 9.6 and truth["tail_silence_s"] == 2.0
    assert truth["turns"][1] == {"speaker": "B", "start_s": 3.5, "end_s": 4.5, "text": "Iya."}
    assert core.reference_text(SCENARIO) == "A: Halo semuanya.\nB: Iya.\nA: Kita mulai.\n"


def test_character_counts_include_turns_and_enrolment_sentences():
    assert core.count_characters(SCENARIO) == len("Halo semuanya.") + len("Iya.") + len("Kita mulai.") + len("Satu dua tiga.")


def test_every_bundled_scenario_is_consistent():
    scenarios = core.load_scenarios(core.DEFAULT_SCENARIOS)
    assert len(scenarios) >= 4
    for s in scenarios.values():
        assert s["turns"] and {t["speaker"] for t in s["turns"]} <= set(s["speakers"]), s["name"]
        assert all(t["text"].strip() and len(t["text"]) < 1500 for t in s["turns"]), s["name"]  # satu giliran, satu permintaan
        for who, sentences in s.get("enrolment", {}).items():
            assert who in s["speakers"] and 3 <= len(sentences) <= 5, s["name"]  # API: 3 sampai 5 contoh suara
    assert any(s["tail_silence_s"] >= 10 for s in scenarios.values())  # regresi 0.10.1: kalimat karangan di ujung sunyi
    assert any(any(len(t["text"]) < 20 for t in s["turns"]) for s in scenarios.values())  # sela pendek
    assert any("tamu" in s["speakers"] and "tamu" not in s.get("enrolment", {}) for s in scenarios.values())  # pembicara tak terdaftar


def test_the_estimate_scales_with_the_model_cost_multiplier_and_never_assumes_free():
    total = core.count_characters(SCENARIO)
    assert core.estimate_credits(SCENARIO, multiplier=0.5) == total * 0.5
    assert core.estimate_credits(SCENARIO, multiplier=None) == total  # tanpa data model: anggap 1 kredit per karakter


def test_the_scenario_file_is_valid_json():
    json.loads(core.DEFAULT_SCENARIOS.read_text(encoding="utf-8"))


def test_the_long_scenario_is_deterministic_and_reaches_the_target_size():
    a = core.long_scenario(["rani", "dimas", "sari"], 3000)
    assert a == core.long_scenario(["rani", "dimas", "sari"], 3000)
    assert a != core.long_scenario(["rani", "dimas", "sari"], 3000, seed=8)
    assert core.count_characters(a) >= 3000 and {t["speaker"] for t in a["turns"]} <= {"rani", "dimas", "sari"}
    assert all(0 < len(t["text"]) < 1500 for t in a["turns"])


def mp3(seconds: float) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"sine=frequency=330:duration={seconds}", "-f", "mp3", "pipe:1"], capture_output=True, check=True
    ).stdout


class FakeClient:
    def __init__(self, languages=("id", "en"), model_can_tts=True):
        self.calls: list[tuple] = []
        self.languages, self.can_tts = languages, model_can_tts

    def models(self):
        return [{"model_id": "eleven_multilingual_v2", "can_do_text_to_speech": self.can_tts, "languages": [{"language_id": c, "name": c} for c in self.languages], "model_rates": {"character_cost_multiplier": 1.0}}]

    def voices(self):
        return [{"voice_id": f"v{i}", "name": f"Suara {i}", "category": "premade"} for i in range(6)] + [{"voice_id": "k1", "name": "Klon", "category": "cloned"}]

    def synthesize(self, voice_id, text, model_id, output_format):
        self.calls.append((voice_id, text, model_id, output_format))
        return mp3(0.4 + 0.01 * len(text) / 10)


def run(tmp_path, *argv, client=None):
    return generate.main(["--out", str(tmp_path), *argv], client=client or FakeClient())


def test_without_yes_nothing_is_synthesised_and_the_estimate_is_printed(tmp_path, capsys):
    client = FakeClient()
    assert run(tmp_path, "--only", "ekor-sunyi", client=client) == 0
    out = capsys.readouterr().out
    assert client.calls == [] and "ekor-sunyi" in out and "karakter" in out and "--yes" in out
    assert not list(tmp_path.glob("*.wav"))


def test_yes_writes_audio_truth_reference_and_enrolment_clips(tmp_path):
    client = FakeClient()
    assert run(tmp_path, "--only", "ekor-sunyi", "--yes", client=client) == 0
    scenario = core.load_scenarios()["ekor-sunyi"]
    with wave.open(str(tmp_path / "ekor-sunyi.wav")) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)
        total = w.getnframes() / w.getframerate()
    truth = json.loads((tmp_path / "ekor-sunyi.truth.json").read_text(encoding="utf-8"))
    assert truth["synthetic"] is True and truth["duration_s"] == pytest.approx(total, abs=0.01)
    assert truth["turns"][-1]["end_s"] == pytest.approx(total - scenario["tail_silence_s"], abs=0.02)  # senyap 15 detik benar-benar di ujung
    assert (tmp_path / "ekor-sunyi.reference.txt").read_text(encoding="utf-8").startswith("rani: Kita tutup dengan ringkas.")
    assert sorted(p.name for p in (tmp_path / "enrolment").glob("*.wav")) == [f"{who}-{i}.wav" for who in ("dimas", "rani") for i in (1, 2, 3)]


def test_a_speaker_keeps_the_same_voice_across_scenarios_and_distinct_speakers_get_distinct_voices(tmp_path):
    client = FakeClient()
    run(tmp_path, "--only", "ekor-sunyi,sela-pendek", "--yes", client=client)
    voices = json.loads((tmp_path / "voices.json").read_text(encoding="utf-8"))
    assert set(voices) == {"rani", "dimas", "sari"} and len(set(voices.values())) == 3
    assert all(v.startswith("v") for v in voices.values())  # hanya suara premade, tak pernah klon
    assert {c[0] for c in client.calls} <= set(voices.values())


def test_a_second_run_reuses_the_cache_and_is_billed_nothing(tmp_path):
    first, second = FakeClient(), FakeClient()
    run(tmp_path, "--only", "ekor-sunyi", "--yes", client=first)
    run(tmp_path, "--only", "ekor-sunyi", "--yes", client=second)
    assert first.calls and second.calls == []


def test_a_model_that_does_not_list_indonesian_is_refused_before_spending_anything(tmp_path, capsys):
    client = FakeClient(languages=("en",))
    assert run(tmp_path, "--only", "ekor-sunyi", "--yes", client=client) == 1
    assert client.calls == [] and "Indonesia" in capsys.readouterr().err


def test_explicit_voices_override_the_account_listing_and_must_be_enough(tmp_path, capsys):
    client = FakeClient()
    assert run(tmp_path, "--only", "ekor-sunyi", "--yes", "--voices", "abc", client=client) == 1  # butuh dua suara
    assert client.calls == [] and "suara" in capsys.readouterr().err
    assert run(tmp_path, "--only", "ekor-sunyi", "--yes", "--voices", "abc,def", client=client) == 0
    assert {c[0] for c in client.calls} == {"abc", "def"}


def test_an_unknown_scenario_name_is_an_error(tmp_path, capsys):
    assert run(tmp_path, "--only", "tidak-ada") == 1
    assert "tidak-ada" in capsys.readouterr().err


def test_the_api_key_is_never_printed(tmp_path, capsys, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "kunci-rahasia-123")
    run(tmp_path, "--only", "ekor-sunyi", "--yes")
    captured = capsys.readouterr()
    assert "kunci-rahasia-123" not in captured.out + captured.err
