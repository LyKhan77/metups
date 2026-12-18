# Releasing and repository settings

Maintainer notes for `github.com/LyKhan77/metups`. The public repository is a single snapshot lineage: the private development history (internal hostnames, old commit metadata) never leaves the maintainer's machine.

## Repository "About"

- **Description** (max 350 characters): `Self-hosted meeting recorder: local Whisper transcription, speaker names from voice prints (with consent), recaps where every claim cites its source, and the Comi assistant. MIT.`
- **Website**: leave empty (there is no hosted service).
- **Topics**: `meeting-recorder`, `meeting-notes`, `transcription`, `speech-to-text`, `whisper`, `faster-whisper`, `speaker-diarization`, `pyannote`, `self-hosted`, `privacy`, `fastapi`, `nextjs`, `pgvector`, `llm`, `docker`, `ai-assistant`.
- **Social preview**: upload `docs/media/social-preview.png` (1280×640) under Settings → General → Social preview. GitHub offers no API for this. The source is `docs/media/social-preview.html`; to regenerate, open it at 1280×640, wait about 9 seconds for the logo animation to finish, and take a screenshot.

With the GitHub CLI (`gh auth login` first):

```bash
gh repo edit LyKhan77/metups \
  --description "Self-hosted meeting recorder: local Whisper transcription, speaker names from voice prints (with consent), recaps where every claim cites its source, and the Comi assistant. MIT." \
  --enable-issues --enable-wiki=false --enable-projects=false --delete-branch-on-merge \
  --add-topic meeting-recorder --add-topic meeting-notes --add-topic transcription --add-topic speech-to-text \
  --add-topic whisper --add-topic faster-whisper --add-topic speaker-diarization --add-topic pyannote \
  --add-topic self-hosted --add-topic privacy --add-topic fastapi --add-topic nextjs \
  --add-topic pgvector --add-topic llm --add-topic docker --add-topic ai-assistant
```

## Settings checklist

- **Security**: private vulnerability reporting on (the issue form and `SECURITY.md` point to it), Dependabot alerts on, automated security-fix pull requests **off**, secret scanning and push protection on.
- **Contributors**: pull request creation limited to collaborators (`gh api -X PATCH repos/LyKhan77/metups -f pull_request_creation_policy=collaborators_only`); the maintainer is the only collaborator. Forking cannot be disabled on a public user repository.
- **Branches**: protect `main` against deletion. Do not require pull-request reviews or status checks: snapshots are published by direct push.
- **Actions**: disabled, there is no CI (`gh api -X PUT repos/LyKhan77/metups/actions/permissions -F enabled=false`). There is no Dependabot configuration either; update dependencies by hand.

## Publishing a new version

1. On `dev`: tests green, version bumped and `CHANGELOG.md` entry written, `python scripts/check_version.py` passes. Scan the tree: no secrets, no internal addresses or hostnames (search the tree with `git grep -nIE` for private addresses such as `192\.168\.` and `10\.`, and for the maintainer's private hostnames), no `TODO.md` or plans (they are git-ignored).
2. Create the snapshot on top of the published one, with the noreply identity and no attribution trailer:

   ```bash
   export GIT_AUTHOR_NAME=LyKhan77 GIT_COMMITTER_NAME=LyKhan77
   export GIT_AUTHOR_EMAIL=228195309+LyKhan77@users.noreply.github.com GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
   git fetch origin main
   SNAP=$(git commit-tree 'HEAD^{tree}' -p origin/main -m "Metups X.Y.Z: <one line summary>")
   git push origin $SNAP:refs/heads/main        # plain fast-forward push
   ```

3. Tag the snapshot. Local tags `vX.Y.Z` point at private history and must never be pushed, so create a differently named local tag and push it under the public name:

   ```bash
   git tag -a public/vX.Y.Z -m "Metups X.Y.Z" $SNAP
   git push origin refs/tags/public/vX.Y.Z:refs/tags/vX.Y.Z
   ```

   Do not run `git fetch --tags` or `git push --tags`.
4. Create the GitHub Release from the matching `CHANGELOG.md` entry and attach the promo videos (they are not in git):

   ```bash
   gh release create vX.Y.Z --repo LyKhan77/metups --title "Metups X.Y.Z" --notes-file release-notes.md \
     promo/out/metups-16x9.mp4 promo/out/metups-9x16.mp4
   ```

   Release assets download rather than play inline. To get an inline player in the README, drag the MP4 into the GitHub web editor of the README once.
