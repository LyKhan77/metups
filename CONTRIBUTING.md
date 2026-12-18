# Contributing to Metups

Thanks for looking. Metups is a small self-hosted project maintained by one person. **Code contributions are by invitation only:** pull requests can only be opened by collaborators, and there is no CI or automated pull request service. Bug reports, questions and ideas are welcome as issues at <https://github.com/LyKhan77/metups>. For quick feedback you can also write to [@kahn_ly on X](https://x.com/kahn_ly).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through the private form in [SECURITY.md](SECURITY.md), not a public issue. Issues have forms that ask for the details we need.

## Ground rules

These are for the maintainer and invited collaborators. There is no CI, so run the full suites locally before pushing.

- **Test first.** A change that alters behaviour comes with a test that failed before the change and passes after. `backend`: `cd backend && uv sync --extra dev && uv run pytest`. `frontend`: `cd frontend && npm ci && npm test`. `tools/setup-asr`: `npm ci && npm test`.
- **One recommender.** The transcription-model recommendation lives in `backend/src/metups/services/asr_models.py`. The setup terminal UI only reads it (`python -m metups.setup_asr --json`); `tools/setup-asr/test/fixtures` must match that output (`UPDATE_FIXTURES=1 pytest backend/tests/test_setup_asr.py -k fixtures` regenerates them).
- **Cite or drop.** Anything the assistant or a recap says must trace back to a transcript segment. Do not add output paths that skip the validation in `services/summary.py`.
- **Privacy by default.** Audio and voice prints stay on the server; do not add a network call that sends them anywhere.
- **Secrets.** Never commit `.env`, API keys or tokens. If you find a leaked secret, rotate it first, then open an issue.

## Conventions

- Commits: `feat:`, `fix:`, `docs:`, `test:` prefixes. Version bumps and the changelog entry go with the change (`CHANGELOG.md`, `scripts/check_version.py`).
- UI copy exists in Indonesian and English (`frontend/src/i18n/messages`); add both.
- The maintainer keeps the working plan locally (`TODO.md`, git-ignored); the design system is `DESIGN.md`. AI coding agents: read `AGENTS.md` first (it also holds the repo rules: no AI attribution, plans are not committed, never push local history).
