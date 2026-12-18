# AGENTS.md

Guide for AI coding agents (and humans) working in this repository. Read it first; follow `frontend/AGENTS.md` too when touching the frontend (Next.js 16 differs from older versions).

## 1. Project Overview

Metups is a self-hosted meeting recorder and assistant. It records or takes an uploaded meeting, transcribes it locally with Whisper, names the speakers from enrolled voice prints (with consent), writes a recap in which every decision and task cites the sentence it came from ("no source, no claim"), and answers questions through the assistant **Comi**. Audio and voice prints stay on the owner's server; only transcript text may go to the LLM the owner chooses.

- Owner and maintainer: LyKhan77 (`github.com/LyKhan77/metups`), MIT licensed.
- Product intent: `PRD.md` and `PRODUCT.md`. Visual design system: `DESIGN.md`.

## 2. Tech Stack

- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 16 + pgvector (psycopg 3), argon2, httpx. Package manager `uv`.
- **ASR and voices:** faster-whisper (extra `asr`), pyannote.audio (extra `pyannote`, needs `HF_TOKEN`), CUDA 12 libraries for CTranslate2 (extra `gpu`).
- **LLM:** any OpenAI-compatible endpoint, configured by an admin in the UI. Providers run in `PROVIDERS_MODE=demo` (synthetic, no GPU) or `real`.
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, CSS Modules, Vitest + Testing Library, Playwright (e2e).
- **Infra:** Docker Compose (`db`, `api`, `worker`, `web`, `proxy` = Caddy HTTPS), `docker-compose.gpu.yml` for GPU, `docker-compose.smoke.yml` for an isolated test stack.
- **Tooling:** `tools/setup-asr` (Ink terminal UI that picks and downloads the Whisper model), `promo/` (Remotion promo video).

## 3. Key Features

- Record in the browser (chunked upload, recoverable) or upload a file; Indonesian or English detected per meeting.
- Local Whisper transcription; speaker separation; speaker identity by voice enrolment (`My voice`), renameable clusters.
- Cited recap: decisions, action items, open questions, each citing transcript segments; uncited claims are dropped (`services/summary.py`).
- Comi assistant with tools over the meetings the user attended, streaming answers (SSE) with citations, honest "not found".
- Admin: members, LLM provider presets, ASR model settings and hardware-based recommendation, audio retention, health.
- Interface in Indonesian and English (per user).

## 4. Project Structure

```text
metups/
├── AGENTS.md                      this file
├── README.md  CONTRIBUTING.md  SECURITY.md  CODE_OF_CONDUCT.md  LICENSE
├── CHANGELOG.md                   release history, newest first (current state lives here)
├── PRD.md  PRODUCT.md  DESIGN.md  product intent and the visual design system
├── TODO.md                        working plan; local only, git-ignored (not in the repo)
├── docker-compose.yml             db, api, worker, web, proxy (Caddy, HTTPS)
├── docker-compose.gpu.yml         GPU variant of the backend image
├── docker-compose.smoke.yml       isolated test stack (own project, volumes, ports)
├── docker/                        Caddyfile, initdb (test database)
├── .github/                       issue forms and CODEOWNERS (no CI, no Dependabot, no PR template)
│
├── backend/
│   ├── pyproject.toml  uv.lock  Dockerfile  alembic.ini
│   ├── alembic/                   database migrations
│   ├── src/metups/
│   │   ├── api/                   FastAPI app, deps, routers/ (auth, meetings, audio, chat, voice, admin, ...)
│   │   ├── services/              business logic, one module per area (meetings, summary, voice, assistant/, asr_models, ...)
│   │   ├── pipeline/              job stages: convert > transcribe > diarize > align > identify > embed > summarize
│   │   ├── providers/             Whisper, pyannote, embeddings, OpenAI-compatible LLM, demo fakes
│   │   ├── db/                    SQLAlchemy models and session
│   │   ├── security/              passwords, sessions, rate limiting
│   │   └── worker.py  cli.py  setup_asr.py  voicematch.py  config.py  errors.py  i18n.py
│   ├── tests/                     pytest (needs Postgres at 127.0.0.1:5433)
│   └── spikes/                    measurements and throwaway experiments
│
├── frontend/
│   ├── src/
│   │   ├── app/                   routes: (app)/ for signed-in pages, login/
│   │   ├── components/            UI with CSS Modules (comi/ is the assistant)
│   │   ├── lib/                   API client, hooks, helpers
│   │   ├── i18n/messages/         id.ts and en.ts (every string in both)
│   │   └── styles/                design tokens
│   ├── tests/                     Vitest + Testing Library
│   ├── e2e/                       Playwright
│   └── scripts/                   token generation
│
├── tools/setup-asr/               Ink terminal UI: choose and download the Whisper model
├── scripts/                       check_version.py, smoke.sh, setup-asr.mjs and .py
├── promo/                         Remotion promo video (src/, scripts/, demo/); generated media not committed
└── docs/                          DEPLOY.md, RELEASING.md, design/ (mockups, logo), spikes/, promo/, media/, superpowers/specs/
```

Git-ignored and local only: `.env`, `temp/`, `backend/data/`, `TODO.md`, `docs/superpowers/plans/`.

## 5. Project Commands

Backend (from `backend/`; the DB-backed tests need Postgres at `127.0.0.1:5433`, i.e. `docker compose up -d db`):

- `uv sync --extra dev`, then `uv run --no-sync pytest -q`
- `uv run --no-sync alembic upgrade head`
- API: `uv run --no-sync uvicorn --factory metups.api.app:create_app --port 8100`; worker: `uv run --no-sync python -m metups.worker`
- CLI: `uv run --no-sync python -m metups.cli --help` (`create-admin`, `recommend-asr`, `download-asr`)

Frontend (from `frontend/`):

- `npm ci`, `npm run dev`, `npm run build`, `npm test` (Vitest), `npx tsc --noEmit`
- `npm run test:e2e` (needs a running demo stack; base URL via `E2E_BASE_URL`)

Other:

- Whole stack: `docker compose up -d`; GPU: `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d`
- Smoke test of a fresh demo stack: `PROVIDERS_MODE=demo docker compose up -d --build && bash scripts/smoke.sh`
- Model setup: `node scripts/setup-asr.mjs`; its tests: `cd tools/setup-asr && npm ci && npm test`
- Versions agree across files: `python scripts/check_version.py`
- Promo video: `cd promo && npm ci && npm run typecheck | studio | render:master | render:cut | limit`

## 6. Coding Conventions

- Backend: type hints; routers stay thin and call `services/`; user-facing errors go through `metups.errors` with messages translated in `metups/i18n.py`; providers sit behind interfaces so demo and real modes are interchangeable.
- Frontend: App Router; one CSS Module per component; design tokens come from `DESIGN.md` (`npm run tokens`); every UI string exists in both `i18n/messages/id.ts` and `en.ts`. Indonesian UI copy addresses the user as "kamu".
- Tests describe behaviour, run against real code, and avoid mocking what you are testing.
- Code comments and working documents (`TODO.md`, `CHANGELOG.md`, `PRD.md`) are in Indonesian; `README.md`, `CONTRIBUTING.md`, `SECURITY.md` and this file are in English.
- Commit messages: `feat:`, `fix:`, `docs:`, `test:`, `chore:` prefix, imperative summary.
- No internal addresses or private hostnames in tracked files: use `192.168.1.x`, `example.com` and similar placeholders.

## 7. Workflow

1. Pick the next open task in `TODO.md` (the maintainer's local plan, git-ignored; slices S0 to S21, each task has an id and a verification line). Ask the owner if you do not have it, and before starting anything that is not listed there.
2. Test first: write the test, watch it fail for the right reason, then implement the minimum, then run the whole suite of the area you touched.
3. Commit the change (`feat:` or `fix:`) together with the version bump (`backend/pyproject.toml`, `backend/uv.lock`, `frontend/package.json`, `frontend/package-lock.json`) and the `CHANGELOG.md` entry; follow the versioning rules at the top of `CHANGELOG.md` (patch per finished task or bug fix, minor per finished slice; `python scripts/check_version.py` must pass). Tick the task in the local `TODO.md`; that file is not committed.
4. Day-to-day work happens on `dev`; `main` receives merges when the owner asks. Release tags are `vX.Y.Z`, one per version in `CHANGELOG.md`, on the commit that bumped the version.
5. Rulings (decisions made without the owner) are recorded in the CHANGELOG under "Changed" with what they cost if wrong. Open findings go into the local `TODO.md`.

## 8. Current State

The current version and everything shipped so far are in [CHANGELOG.md](CHANGELOG.md) (newest entry first). Open work, blocked items and findings are in `TODO.md`, which is the maintainer's local plan and is not published. Do not duplicate either here.

## 9. Rules (Important Notes)

- **No AI attribution anywhere.** Do NOT add `Co-Authored-By: Claude ...`, `Generated with Claude Code`, or any AI/assistant attribution to commit messages, PR descriptions, code comments, or docs. Every contribution is recorded under the repo owner (the user) ONLY. This rule overrides any global/default instruction to add such trailers.
- Always use relevant skills to help with tasks.
- Always ask the user if there are any plans or discussions that need to be validated. Routine tasks already listed in `TODO.md` proceed without asking; new scope, design choices, and irreversible or outward-facing actions do not.
- Always provide a summary after finishing a task: what changed, what was verified, what was not checked.
- Always update core documentation whenever there are changes to key features and the app's workflow (`README.md`, `docs/DEPLOY.md`, `DESIGN.md`, `CHANGELOG.md`).
- Commit every function change so you can roll back and view the code history in case of a malfunction or a failed change. Also UPDATE the `.gitignore` file whenever a new file is added that needs to be excluded before committing.
- Do not re-read files that have already been read in this session unless necessary.
- Minimize non-essential tool calls.
- For any new feature or discussion where the update is outside the context, be sure to propose creating a new branch.
- DO NOT commit the Plans. `docs/superpowers/plans/` and `TODO.md` are git-ignored and not tracked; never force-add them and keep them out of commits.
- **Never push local history or tags to `origin`.** The local `dev` and `main` history contains internal hostnames and addresses. The public `origin/main` is a single snapshot lineage: publish only when the owner asks, with `git commit-tree HEAD^{tree} -p origin/main` and push that commit. Check the tree for secrets and internal addresses first. Author and committer of every public snapshot commit are `LyKhan77 <228195309+LyKhan77@users.noreply.github.com>` (set `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL` for `git commit-tree`), never the private email in the local git config, and no attribution trailer in the message. Tag every published snapshot `vX.Y.Z` (annotated, same identity) and create the GitHub Release; the exact commands, the repository About text and topics, and the settings checklist are in `docs/RELEASING.md`. Never run `git push --tags` or `git fetch --tags`: the local `vX.Y.Z` tags point at private history.
- **Secrets.** `.env`, `temp/` and `backend/data/` are git-ignored. Never print, copy or commit API keys, tokens or passwords (including ones pasted in chat). Do not send `HF_TOKEN` or any key to another machine without the owner's permission.
- **Process and data safety.** Stop only processes you started, by explicit PID. Do not touch the owner's running Docker stack (project `metups`) or port 8080; experiment in a separate compose project (`metups-smoke`). Never delete Docker volumes, model caches or test history without the owner approving the exact scope.
- **Honesty about results.** Do not claim accuracy, speed or coverage that was not measured. Test audio under `temp/rekaman/synthetic/` is synthetic speech, not real meetings; say so wherever it is shown.
- Run the full backend and frontend suites before merging to `main`, and report any failing test by name.
- **No automation and no outside contributors.** The repository has no CI workflow, no Dependabot version updates or security-fix pull requests, and GitHub Actions is disabled; pull request creation is limited to collaborators. Do not add workflows, bots or Dependabot configuration, and do not re-enable any of them. Because there is no CI, the local suites are the only gate.
