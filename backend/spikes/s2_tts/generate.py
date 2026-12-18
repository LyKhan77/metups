"""Membuat rekaman uji sintetis (ElevenLabs) beserta kebenaran dasarnya untuk S1.3 (WER bahasa) dan S6.5 (ambang suara).

    python generate.py                         # hanya perkiraan biaya, tak menagih apa pun
    python generate.py --yes                   # sintesis semua skenario (menagih kredit ElevenLabs)
    python generate.py --only ekor-sunyi --yes
    python generate.py --list-voices           # suara premade yang tersedia di akunmu

Kunci API dibaca dari variabel lingkungan ELEVENLABS_API_KEY atau baris itu di `.env` repo; tak pernah dicetak.
Keluaran (di luar git; `temp/` diabaikan): <out>/<skenario>.wav|.truth.json|.reference.txt, <out>/enrolment/<pembicara>-<n>.wav, <out>/voices.json.
Klip per giliran di-cache menurut (suara, model, teks), jadi menjalankan ulang tidak menagih lagi.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import tts_core as core

API = "https://api.elevenlabs.io"
REPO_ROOT = Path(__file__).resolve().parents[3]
KEY_NAME = "ELEVENLABS_API_KEY"
LANGUAGE = "id"


class ApiError(RuntimeError):
    pass


class HttpClient:
    """Pembungkus tipis HTTP. Bentuk jawaban /v1/voices belum dicocokkan dengan dokumentasi; `--voices` melewatinya."""

    def __init__(self, key: str):
        self._key = key

    def _call(self, method: str, path: str, body: dict | None = None, query: dict | None = None) -> bytes:
        url = f"{API}{path}" + (f"?{urllib.parse.urlencode(query)}" if query else "")
        data = json.dumps(body).encode() if body is not None else None
        headers = {"xi-api-key": self._key, "Accept": "*/*"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        for attempt in range(5):
            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=180) as res:
                    return res.read()
            except urllib.error.HTTPError as e:
                text = e.read()[:200].decode("utf-8", "replace")
                if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                    time.sleep(2**attempt * 2)
                    continue
                if e.code == 401:
                    raise ApiError("ElevenLabs menolak kunci API (401).") from None
                raise ApiError(f"ElevenLabs menjawab {e.code}: {text}") from None
            except urllib.error.URLError as e:
                if attempt < 4:
                    time.sleep(2**attempt)
                    continue
                raise ApiError(f"Tak bisa menghubungi ElevenLabs: {e.reason}") from None
        raise ApiError("ElevenLabs tak menjawab.")

    def models(self) -> list[dict]:
        return json.loads(self._call("GET", "/v1/models"))

    def voices(self) -> list[dict]:
        data = json.loads(self._call("GET", "/v1/voices"))
        return data["voices"] if isinstance(data, dict) else data

    def synthesize(self, voice_id: str, text: str, model_id: str, output_format: str) -> bytes:
        return self._call("POST", f"/v1/text-to-speech/{voice_id}", body={"text": text, "model_id": model_id}, query={"output_format": output_format})


def read_key(env_file: Path) -> str | None:
    if os.environ.get(KEY_NAME):
        return os.environ[KEY_NAME]
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == KEY_NAME and value.strip():
                return value.strip().strip("\"'")
    return None


def to_wav(mp3: bytes) -> bytes:
    """MP3 -> WAV 16 kHz mono 16-bit lewat berkas sementara (keluaran pipa ffmpeg tak punya panjang di header)."""
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp, "in.mp3"), Path(tmp, "out.wav")
        src.write_bytes(mp3)
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-ar", str(core.SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le", str(dst)], capture_output=True, text=True)
        if r.returncode != 0:
            raise ApiError(f"ffmpeg gagal mengubah klip: {r.stderr.strip()[-200:]}")
        return dst.read_bytes()


def pick_model(models: list[dict], wanted: str) -> dict:
    model = next((m for m in models if m.get("model_id") == wanted), None)
    if model is None or not model.get("can_do_text_to_speech"):
        raise ApiError(f"Model {wanted} tidak tersedia untuk text-to-speech di akunmu.")
    if LANGUAGE not in {lang.get("language_id") for lang in model.get("languages", [])}:
        raise ApiError(f"Model {wanted} tidak mencantumkan bahasa Indonesia ({LANGUAGE}); pilih model lain dengan --model.")
    return model


def assign_voices(speakers: list[str], explicit: list[str] | None, client) -> dict[str, str]:
    if explicit is not None:
        pool = explicit
    else:
        pool = [v["voice_id"] for v in client.voices() if v.get("category") == "premade"]  # tak pernah suara klon orang sungguhan
    if len(pool) < len(speakers):
        raise ApiError(f"Butuh {len(speakers)} suara berbeda untuk {', '.join(speakers)}, tersedia {len(pool)}. Beri --voices id1,id2,...")
    return dict(zip(speakers, pool, strict=False))


def clip(client, cache: Path, voice: str, text: str, model: str, fmt: str) -> bytes:
    digest = hashlib.sha1(f"{model}|{fmt}|{text}".encode()).hexdigest()[:16]
    path = cache / f"{voice}_{digest}.mp3"
    if not path.is_file():
        cache.mkdir(parents=True, exist_ok=True)
        path.write_bytes(client.synthesize(voice, text, model, fmt))
    return to_wav(path.read_bytes())


def main(argv: list[str] | None = None, client=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", type=Path, default=REPO_ROOT / "temp" / "rekaman" / "synthetic")
    p.add_argument("--only", help="nama skenario dipisah koma")
    p.add_argument("--yes", action="store_true", help="benar-benar sintesis (menagih kredit)")
    p.add_argument("--model", default="eleven_multilingual_v2")
    p.add_argument("--format", default="mp3_44100_128")
    p.add_argument("--voices", help="id suara dipisah koma, sesuai urutan kemunculan pembicara")
    p.add_argument("--list-voices", action="store_true")
    p.add_argument("--include-long", action="store_true", help="tambah skenario panjang dari templat")
    p.add_argument("--long-chars", type=int, default=20000)
    p.add_argument("--env-file", type=Path, default=REPO_ROOT / ".env")
    args = p.parse_args(argv)

    def fail(message: str) -> int:
        print(message, file=sys.stderr)
        return 1

    scenarios = core.load_scenarios()
    if args.include_long:
        scenarios["panjang"] = core.long_scenario(["rani", "dimas", "sari"], args.long_chars)
    if args.only:
        names = [n.strip() for n in args.only.split(",") if n.strip()]
        unknown = [n for n in names if n not in scenarios]
        if unknown:
            return fail(f"Skenario tak dikenal: {', '.join(unknown)}. Tersedia: {', '.join(scenarios)}.")
        scenarios = {n: scenarios[n] for n in names}
    if not args.format.startswith("mp3_"):
        return fail("Hanya format mp3_* yang didukung (klip didekode ffmpeg).")

    needs_api = args.yes or args.list_voices
    if client is None and needs_api:
        key = read_key(args.env_file)
        if not key:
            return fail(f"{KEY_NAME} belum diisi. Taruh di .env (git-ignored) atau variabel lingkungan; jangan tempel di chat.")
        client = HttpClient(key)

    try:
        if args.list_voices:
            for v in client.voices():
                print(f"{v.get('voice_id')}\t{v.get('category')}\t{v.get('name')}")
            return 0

        multiplier = None
        if args.yes:
            model = pick_model(client.models(), args.model)
            multiplier = (model.get("model_rates") or {}).get("character_cost_multiplier")
        total_chars = sum(core.count_characters(s) for s in scenarios.values())
        print(f"{'skenario':<20}{'giliran':>8}{'karakter':>10}{'kredit*':>10}")
        for s in scenarios.values():
            print(f"{s['name']:<20}{len(s['turns']):>8}{core.count_characters(s):>10}{core.estimate_credits(s, multiplier):>10.0f}")
        print(f"{'jumlah':<20}{'':>8}{total_chars:>10}{sum(core.estimate_credits(s, multiplier) for s in scenarios.values()):>10.0f}")
        print("* 1 kredit per karakter dikali pengali model" + ("" if multiplier is not None else " (pengali belum diketahui: dianggap 1)"))
        if not args.yes:
            print("Belum ada yang disintesis. Tambahkan --yes untuk menagih kredit ElevenLabs.")
            return 0

        speakers = list(dict.fromkeys(t["speaker"] for s in scenarios.values() for t in s["turns"]))
        voices = assign_voices(speakers, [v.strip() for v in args.voices.split(",")] if args.voices else None, client)
        out = args.out
        (out / "enrolment").mkdir(parents=True, exist_ok=True)
        (out / "voices.json").write_text(json.dumps(voices, indent=2), encoding="utf-8")
        cache = out / "cache"

        enrol: dict[str, list[str]] = {}
        for s in scenarios.values():
            for who, sentences in s.get("enrolment", {}).items():
                if enrol.setdefault(who, sentences) != sentences:
                    return fail(f"Kalimat pendaftaran {who} berbeda antarskenario.")
        for who, sentences in enrol.items():
            for i, sentence in enumerate(sentences, 1):
                (out / "enrolment" / f"{who}-{i}.wav").write_bytes(clip(client, cache, voices[who], sentence, args.model, args.format))

        for s in scenarios.values():
            clips = [clip(client, cache, voices[t["speaker"]], t["text"], args.model, args.format) for t in s["turns"]]
            audio, spans = core.join(s, clips)
            total_s = len(audio) / 2 / core.SAMPLE_RATE
            (out / f"{s['name']}.wav").write_bytes(audio)
            (out / f"{s['name']}.truth.json").write_text(json.dumps(core.truth(s, spans, total_s), ensure_ascii=False, indent=2), encoding="utf-8")
            (out / f"{s['name']}.reference.txt").write_text(core.reference_text(s), encoding="utf-8")
            print(f"{s['name']}: {total_s / 60:.1f} menit -> {out / (s['name'] + '.wav')}")
        return 0
    except ApiError as e:
        return fail(str(e))


if __name__ == "__main__":
    sys.exit(main())
