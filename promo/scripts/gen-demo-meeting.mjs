// Membuat rapat demo berbahasa Inggris dengan tiga pembicara (suara ElevenLabs) dan sampel pendaftaran suara masing-masing.
// Hasilnya diproses oleh pipeline Metups sungguhan; teks di video berasal dari keluaran itu, bukan dari naskah ini.
// Kunci dibaca dari ../.env dan tidak dicetak. Berkas yang sudah ada dilewati.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "..", "demo", "audio");
mkdirSync(dir, { recursive: true });
const env = readFileSync(join(here, "..", "..", ".env"), "utf8");
const KEY = (/^ELEVENLABS_API_KEY=(.*)$/m.exec(env)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");

// Nama rekaan; suara premade ElevenLabs yang berbeda dari narator (Brian).
const PEOPLE = { rani: "EXAVITQu4vr4xnSDxMaL", dimas: "bIHbv24MWmeRgasZH58o", sari: "cgSgspJ2msm6clMCkdW9" };
const TURNS = [
  ["rani", "Okay, let's start the weekly product sync. Three things today: onboarding, the server quota, and the launch date."],
  ["dimas", "On onboarding, I tested the new flow with five users. Four of them finished in under two minutes."],
  ["rani", "Great. So we decided to ship the new onboarding flow to everyone next Monday, right?"],
  ["sari", "Yes, but we should keep the old flow behind a flag for a week, in case something breaks."],
  ["dimas", "Agreed. I'll set up the feature flag by Thursday."],
  ["rani", "Second topic: the server quota. Sari, where are we?"],
  ["sari", "We're at eighty percent of the GPU quota. I'll ask infrastructure to double it before the launch."],
  ["rani", "Good. Please send me the request by Wednesday."],
  ["sari", "Will do."],
  ["rani", "Last one: the launch date. I proposed the twenty-fourth, but Dimas has concerns."],
  ["dimas", "I'd rather wait until the thirty-first. The holiday traffic could hide real bugs."],
  ["rani", "Fair point. Let's leave that open and decide on Friday, after the first metrics."],
  ["rani", "Okay, I'll write up the notes. Thanks, everyone."],
];
const ENROL = {
  rani: ["The quick brown fox watches the quiet harbor while the morning fog slowly lifts over the water.", "Please remember that every decision we make today should be written down with a clear owner and a date.", "I usually start my day with a short walk, a strong coffee, and a careful look at the calendar."],
  dimas: ["The old bridge crosses the river just where the valley opens toward the northern hills and the farms.", "When the server restarts, the logs show a small delay, and then everything comes back online normally.", "I would rather test one thing carefully than ship three things quickly and discover problems later."],
  sari: ["Bright lanterns hung along the narrow street as the market closed and the musicians packed their instruments.", "Our budget review is on the calendar for the end of the month, and the numbers look steady so far.", "She carried a small notebook everywhere, writing down names, dates, and the little details people forget."],
};

async function tts(voice, text, out) {
  if (existsSync(out)) return;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, { method: "POST", headers: { "xi-api-key": KEY, "content-type": "application/json", accept: "audio/mpeg" }, body: JSON.stringify({ text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.2 } }) });
  if (!res.ok) throw new Error(`TTS ${res.status} ${(await res.text()).slice(0, 160).replace(KEY, "***")}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
}
const ff = (...a) => { const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" }); if (r.status !== 0) throw new Error("ffmpeg gagal"); };

for (let i = 0; i < TURNS.length; i++) await tts(PEOPLE[TURNS[i][0]], TURNS[i][1], join(dir, `turn-${String(i).padStart(2, "0")}.mp3`));
for (const [who, lines] of Object.entries(ENROL)) for (let i = 0; i < lines.length; i++) await tts(PEOPLE[who], lines[i], join(dir, `enrol-${who}-${i + 1}.mp3`));

// satu berkas rapat: tiap giliran 16 kHz mono, jeda 0,45 dtk antar giliran
const list = [];
ff("-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "0.45", join(dir, "gap.wav"));
for (let i = 0; i < TURNS.length; i++) {
  const n = String(i).padStart(2, "0");
  ff("-i", join(dir, `turn-${n}.mp3`), "-ar", "16000", "-ac", "1", join(dir, `turn-${n}.wav`));
  list.push(`file 'turn-${n}.wav'`, "file 'gap.wav'");
}
writeFileSync(join(dir, "list.txt"), list.join("\n"));
ff("-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-c", "copy", join(dir, "sprint-sync.wav"));
for (const who of Object.keys(ENROL)) for (let i = 1; i <= 3; i++) ff("-i", join(dir, `enrol-${who}-${i}.mp3`), "-ar", "16000", "-ac", "1", join(dir, `enrol-${who}-${i}.wav`));
writeFileSync(join(here, "..", "demo", "script.json"), JSON.stringify({ people: Object.keys(PEOPLE), turns: TURNS }, null, 2));
console.log("ok sprint-sync.wav e 9 amostras");
