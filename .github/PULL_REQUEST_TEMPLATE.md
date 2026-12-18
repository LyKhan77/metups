## What and why

<!-- One or two sentences: what changes, and the problem it solves. Link the issue if there is one. -->

## How it was checked

<!-- Commands you ran and what they showed. Name any test you did not run. -->

## Checklist

- [ ] A test failed before the change and passes after it (behaviour changes only)
- [ ] `backend`: `uv run pytest`, `frontend`: `npm test` and `npx tsc --noEmit` pass for the areas touched
- [ ] UI text exists in both `id.ts` and `en.ts`
- [ ] `CHANGELOG.md` has an entry and `python scripts/check_version.py` passes
- [ ] README or `docs/` updated if a feature or the workflow changed
- [ ] No secrets, tokens, recordings of real people, or internal addresses in the diff
- [ ] Nothing sends audio or voice prints off the server, and recaps still cite their sources
