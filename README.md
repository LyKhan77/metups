<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/metups-logo-dark.svg">
  <img alt="metups" src="docs/media/metups-logo-light.svg" width="380">
</picture>

### Self-hosted meeting memory.

Record a meeting. Get a transcript with names, a recap where **every claim cites its source**, and an assistant that answers only from what was actually said.

[![License: MIT](https://img.shields.io/badge/license-MIT-ebe6da?style=flat-square&labelColor=101012)](LICENSE)
[![Version](https://img.shields.io/github/v/tag/LyKhan77/metups?label=version&style=flat-square&labelColor=101012&color=ebe6da)](https://github.com/LyKhan77/metups/tags)
[![Docker](https://img.shields.io/badge/run%20with-Docker-ff4f8b?style=flat-square&labelColor=101012)](#quick-start)
[![Whisper](https://img.shields.io/badge/ASR-Whisper%20on%20your%20hardware-ff9a3d?style=flat-square&labelColor=101012)](#choose-a-transcription-model)
[![Feedback](https://img.shields.io/badge/feedback-%40kahn__ly-ebe6da?style=flat-square&labelColor=101012)](https://x.com/kahn_ly)

<img src="docs/media/promo.gif" alt="Metups in 12 seconds: a cited recap, one click on a citation, and the sentence it came from" width="860">

</div>

## Why Metups

- **Your meetings stay yours.** Speech recognition runs on your own CPU or NVIDIA GPU. Audio and voice prints never leave your server; only transcript text goes to the language model *you* choose.
- **Recaps you can check.** Decisions, action items and open questions each carry `[S<id>]` references to the exact transcript sentence. A claim without a valid source is dropped, not shown.
- **An assistant that says "I don't know".** Ask **Comi** "What did we decide about onboarding?" and it answers from the meetings you attended, with citations, or tells you the data is not there.

## What it does

| | |
|---|---|
| **Record or upload** | Record in the browser (sent in chunks, so a dropped connection does not lose it) or upload a file. |
| **Local speech recognition** | Whisper (`faster-whisper`) transcribes on CPU or GPU and detects **English or Indonesian** by itself. Admins pick the model in Settings → Transcription, which shows what hardware the worker sees and recommends the most accurate model that fits. |
| **Speakers with names** | Optional voice enrolment (pyannote) recognises team members in later meetings. Voice prints are biometric data: stored only on your server, only with consent, deletable any time. |
| **Cited recap** | Summary, decisions, action items and open questions, each linked to its source sentence; click a citation and the audio jumps there. |
| **Comi** | A meeting assistant that reads only meetings you attended (admins can read all) and cites what it finds. |
| **Bring your own LLM** | Any OpenAI-compatible endpoint. Presets for OpenRouter, OpenCode Zen and Go, OpenAI, Gemini, Groq, Together, Mistral, DeepSeek, Cerebras, Fireworks, xAI, Ollama and LM Studio; "Load model list" lets you pick from the provider. Metups warns before sending transcripts outside your network, and a saved API key is never sent to a different host. |
| **Teams** | Admins manage members and settings; members see the meetings they take part in. Audio retention is configurable. Interface in Indonesian and English, per user. |

## See it work

<p align="center"><img src="docs/media/tutorial-app.gif" alt="Walkthrough: sign in, upload a meeting, read the cited recap, ask Comi" width="860"></p>

**A real run, not a mockup.** This is the app itself processing a 2.5-minute Indonesian test recording (three synthetic voices, `rapat-tiga-orang`) on a laptop with a 4 GB RTX 3050. The clock is real time (1:46 end to end, most of it the LLM writing the recap), sped up for the clip; the three speakers are matched to their enrolled voices, and clicking a citation plays the exact sentence.

<p align="center"><img src="docs/media/live-demo.gif" alt="A real run: upload a test recording, the pipeline works through its stages, the transcript and cited decisions appear, and a click on a citation plays the source sentence" width="860"></p>

## Quick start

You need Docker with Compose v2, Node.js 22+ and Python 3.10+ (only for the one-time setup), and an OpenAI-compatible LLM endpoint for recaps and Comi. An NVIDIA GPU is optional.

```bash
git clone https://github.com/LyKhan77/metups.git && cd metups
cp .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(48))"   # paste the result as SECRET_KEY in .env
node scripts/setup-asr.mjs        # pick your language, check your hardware, choose a model, build and download
docker compose up -d              # with a GPU: docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
docker compose exec api python -m metups.cli create-admin --email john.doe@example.com --name "John Doe"
```

<p align="center"><img src="docs/media/tutorial-setup.gif" alt="The setup terminal UI: language, hardware, model table, build and download" width="760"></p>

Open `https://localhost` (the bundled Caddy proxy uses an internal CA, so your browser warns until you trust it; see [docs/DEPLOY.md](docs/DEPLOY.md)). Sign in, then open **Settings → AI model**, choose a provider, and enter your address, model and key.

> No model yet? `PROVIDERS_MODE=demo docker compose up -d --build` starts the interface with clearly marked synthetic content.

### Choose a transcription model

`node scripts/setup-asr.mjs` is a terminal UI (English or Indonesian, your choice on the first screen). It detects your CPU, RAM and GPU, accounts for what Docker can actually give the containers, tests whether Docker can hand over your GPU, and recommends the **most accurate model that fits**. You can pick any other. It writes `ASR_MODEL`, `ASR_DEVICE` and `ASR_COMPUTE_TYPE` to `.env`, builds the images, and downloads the model. A model already in your Hugging Face cache is copied instead of downloaded again. Run it again any time to change the model, or change it in Settings → Transcription without a restart.

No Node? `python scripts/setup-asr.py` is the plain-text version.

### Speaker names (optional)

Add `HF_TOKEN=hf_...` to `.env` (accept the terms of [pyannote/speaker-diarization-community-1](https://hf.co/pyannote/speaker-diarization-community-1) with the same account) and `METUPS_EXTRAS=--extra asr --extra gpu --extra pyannote` (drop `--extra gpu` on CPU-only machines), then `docker compose build`. Without them the whole recording is treated as one speaker. Members enrol their voice under **My voice**.

## How it works

```mermaid
flowchart LR
  A[Browser: record or upload] --> B[convert]
  B --> C[Whisper: transcribe]
  C --> D[pyannote: diarize]
  D --> E[align]
  E --> F[identify speakers]
  F --> G[index for search]
  G --> H[LLM: cited summary]
  H --> I[(Postgres + pgvector)]
  I --> J[Recap and Comi]
```

| Service | What it is |
|---|---|
| `web` | Next.js 16 (React 19) interface |
| `api` | FastAPI backend, SQLAlchemy and Alembic on Postgres with pgvector |
| `worker` | The pipeline above |
| `db` | Postgres + pgvector |
| `proxy` | Caddy, HTTPS with an internal CA |

## Privacy and security

- Audio is stored on your server and deleted after a retention period you set (90 days by default).
- Voice prints are stored only with explicit consent and can be deleted at any time.
- Comi only reads meetings the user attended (admins can read every meeting).
- Metups 1.x is built for a single team on a private network and is **not** hardened for exposure to the public internet. There is no audit log and no viewer role yet.

## Documentation

[docs/DEPLOY.md](docs/DEPLOY.md) (deployment, HTTPS, GPU; in Indonesian) · [PRD.md](PRD.md) (product intent) · [DESIGN.md](DESIGN.md) (design system) · [CHANGELOG.md](CHANGELOG.md) (working plan) · [docs/promo/STORYBOARD.md](docs/promo/STORYBOARD.md) (how the promo video was made).

## Development

```bash
# backend
cd backend && uv sync --extra dev && uv run pytest

# frontend
cd frontend && npm ci && npm test        # unit tests (Vitest)
npm run test:e2e                          # Playwright + axe, against a running demo stack

# setup terminal UI
cd tools/setup-asr && npm ci && npm test

# promo video (Remotion)
cd promo && npm ci && npm run studio
```

## Status and known limits

- Recording from a second device over HTTPS, and accuracy on long real meetings with many speakers, are validated only on synthetic audio so far.
- One language per meeting: a meeting that switches language halfway is transcribed in the detected language only.
- Browsers only allow the microphone on secure origins, so recording from another device needs HTTPS through the proxy (`SITE_ADDRESS` in `.env`).

## Feedback

Tell me what you think: **[@kahn_ly on X](https://x.com/kahn_ly)**. Issues are welcome; pull requests are limited to invited collaborators.

## License

[MIT](LICENSE). The promo video's music and voice were generated with ElevenLabs.
