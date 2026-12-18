# Metups promo video

Remotion project for the Metups promo: a 16:9 master (X) and a 9:16 cut (Instagram Reels, TikTok). The storyboard and the claims ledger are in [`../docs/promo/STORYBOARD.md`](../docs/promo/STORYBOARD.md).

The screens in the video are simulated UI built from the app's real design tokens and labels, but **the text on them is real pipeline output**: the demo meeting was generated with ElevenLabs voices, processed by Metups in Docker (Whisper large-v3-turbo on GPU, pyannote speaker recognition, an LLM recap), and Comi's answers were asked through the API. `demo/demo.json` is built from that output by `scripts/build-demo-data.py`.

```bash
npm ci
npm run studio                      # preview
npm run render:master               # out/metups-16x9.mp4
npm run render:cut                  # out/metups-9x16.mp4
```

Rebuilding the media from scratch (needs an ElevenLabs key in `../.env`, and the Docker stack for the demo meeting):

```bash
node scripts/gen-audio.mjs all                 # narration, sound effects (music: see the note below)
node scripts/gen-demo-meeting.mjs              # 3-speaker English meeting + voice enrolment samples
# process demo/audio/sprint-sync.wav in Metups, save the meeting JSON and Comi's answers, then:
python scripts/build-demo-data.py demo/m5.raw.json demo/chat-answer.sse demo/chat-notfound.sse
node scripts/record-tutorial.mjs               # real-app tutorial recording
bash scripts/make-gifs.sh                      # README GIFs
```

Music was generated with the ElevenLabs Music model (`eleven_music_v2_5`, instrumental) from the prompts in the storyboard and trimmed so the first impact lands on the logo reveal. Generated audio is not committed (`public/audio/` is ignored); regenerate it with the scripts above.
