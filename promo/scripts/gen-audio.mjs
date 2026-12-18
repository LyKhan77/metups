// Membuat musik, efek suara, dan narasi lewat ElevenLabs. Kunci dibaca dari ../.env (ELEVENLABS_API_KEY) dan tidak pernah dicetak.
// Berkas yang sudah ada dilewati (tidak memakai kredit dua kali); hapus berkasnya untuk membuat ulang.
//   node scripts/gen-audio.mjs sfx|vo|music|all [--voice NAMA] [--only nama1,nama2]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "public", "audio");
mkdirSync(outDir, { recursive: true });
const env = readFileSync(join(here, "..", "..", ".env"), "utf8");
const KEY = (/^ELEVENLABS_API_KEY=(.*)$/m.exec(env)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
if (!KEY) throw new Error("ELEVENLABS_API_KEY tidak ada di .env");

const args = process.argv.slice(2);
const what = args[0] ?? "all";
const flag = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const only = flag("only")?.split(",");
const VOICES = { brian: "nPczCjzI2devNBz1zQrb", sarah: "EXAVITQu4vr4xnSDxMaL", river: "SAz9YHcvj6GT2YYXdXww" };
const voice = VOICES[(flag("voice") ?? "brian").toLowerCase()];
if (!voice) throw new Error("suara tidak dikenal");

async function call(path, body, label) {
  const res = await fetch(`https://api.elevenlabs.io${path}`, { method: "POST", headers: { "xi-api-key": KEY, "content-type": "application/json", accept: "audio/mpeg" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`${label}: HTTP ${res.status} ${t.slice(0, 240)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}
const save = (name, buf) => { writeFileSync(join(outDir, name), buf); console.log(`ok ${name} (${(buf.length / 1024).toFixed(0)} KB)`); };
const want = (name) => (!only || only.includes(name.replace(/\.mp3$/, ""))) && !existsSync(join(outDir, name));

// ---- efek suara ----------------------------------------------------------------------------------------------------
const SFX = {
  room: ["muffled office meeting room ambience, several overlapping distant voices, low murmur, no intelligible words", 3],
  ping: ["soft clean digital notification ping, a single chime", 1],
  impact: ["deep cinematic sub-bass impact hit with a short reverb tail, black hole boom", 3],
  ring: ["ethereal shimmering swoosh as a glowing ring draws itself, rising airy synth sweep", 2],
  click: ["crisp soft modern user interface button click", 0.6],
  rec: ["short electronic record start blip, two quick rising tones", 1],
  type: ["gentle rapid soft keyboard typing ticks", 2],
  split: ["quick airy whoosh with colorful sparkle, one sound splitting into three", 1.2],
  pop: ["satisfying soft bubble pop, highlight accent", 0.6],
  scrub: ["short audio tape scrub rewind blip", 1],
  orb: ["low pulsing energy orb heartbeat thump with a cosmic hum", 3],
  notfound: ["soft gentle descending two-note tone, empathetic, not an error buzzer", 1.2],
  lock: ["metallic vault lock click with soft reverb", 1],
  chime: ["warm glowing final chime with a shimmering tail, cinematic logo sting", 3],
  whoosh: ["short deep suction whoosh as everything collapses into a single point, then a soft bloom", 1.2],
};

// ---- narasi (master dan potongan vertikal) --------------------------------------------------------------------------
const VO = {
  "hook-1": "Who said that?",
  "hook-2": "What did we decide?",
  "hook-3": "Did anyone write it down?",
  "master-reveal": "Meet Metups.",
  "master-record": "Record in your browser, or drop in a file.",
  "master-transcribe": "Whisper runs on your own hardware, and detects English or Indonesian by itself.",
  "master-speakers": "It learns your team's voices, with their consent, and puts a name on every line.",
  "master-recap": "Every decision and task points to the exact sentence it came from. No source, no claim.",
  "master-comi": "Ask Comi what was decided. It answers from meetings you attended, with sources, and tells you when it doesn't know.",
  "master-live": "Drop in a file. Whisper runs on your own hardware and detects the language by itself. No mockup: a test recording, through the real pipeline.",
  "master-yours": "Self-hosted. Your audio stays on your server. Bring your own model. MIT licensed.",
  "master-feedback": "Try it, and tell me what you think.",
  "cut-reveal": "Meet Metups.",
  "cut-rt": "Record it. Whisper transcribes it on your own hardware, in English or Indonesian.",
  "cut-live": "Whisper transcribes on your own hardware. And no mockup: this is a test recording, through the real pipeline.",
  "cut-recap": "Every decision and task points to the sentence it came from. No source, no claim.",
  "cut-comi": "Ask Comi. It answers with sources, or says it doesn't know.",
  "cut-feedback": "Self-hosted. Yours. Try it, and tell me what you think.",
};

// ---- musik: rencana bagian mengikuti storyboard -----------------------------------------------------------------------
const GLOBAL = ["cinematic dark electronic", "warm analog synthesizers", "deep sub bass", "cosmic ambient texture", "minimal pulsing rhythm", "96 BPM", "instrumental", "tasteful modern film trailer for software"];
const NEG = ["vocals", "singing", "lyrics", "rock guitar", "heavy metal", "country", "comedy"];
const section = (name, ms, styles) => ({ section_name: name, duration_ms: ms, positive_local_styles: styles, negative_local_styles: [], lines: [] });
const MUSIC = {
  "music-16x9": [
    section("Tension and impact", 5400, ["low rising tension for 3 seconds with a ticking pulse", "then a massive deep sub impact hit exactly at 3 seconds", "cinematic riser"]),
    section("Groove", 18500, ["minimal pulsing synth groove", "steady kick and soft hi-hats", "growing warmth and confidence"]),
    section("Peak", 8500, ["bright uplifting arpeggio lead joins", "full energy and melody", "triumphant but restrained"]),
    section("Cosmic pad", 8000, ["drops to a spacious cosmic pad", "mysterious, curious, gentle pulse", "low-pass filtered"]),
    section("Resolution", 13200, ["warm resolving chord progression", "hopeful and glowing", "slow fade of the rhythm", "ends with a soft final chord"]),
  ],
  "music-9x16": [
    section("Tension and impact", 5500, ["low rising tension for 3 seconds with a ticking pulse", "then a massive deep sub impact hit exactly at 3 seconds", "cinematic riser"]),
    section("Groove", 6200, ["minimal pulsing synth groove", "steady kick and soft hi-hats", "growing warmth"]),
    section("Peak", 6500, ["bright uplifting arpeggio lead joins", "full energy and melody", "triumphant but restrained"]),
    section("Cosmic pad", 6500, ["spacious cosmic pad, mysterious and gentle", "soft pulse"]),
    section("Resolution", 5500, ["warm resolving chord", "hopeful and glowing", "ends with a soft final chord"]),
  ],
};

try {
  if (what === "sfx" || what === "all") for (const [n, [text, s]] of Object.entries(SFX)) if (want(`${n}.mp3`)) save(`${n}.mp3`, await call("/v1/sound-generation?output_format=mp3_44100_128", { text, duration_seconds: s, prompt_influence: 0.5 }, `sfx ${n}`));
  if (what === "vo" || what === "all") for (const [n, text] of Object.entries(VO)) if (want(`vo-${n}.mp3`)) save(`vo-${n}.mp3`, await call(`/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, { text, model_id: "eleven_v4", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.35, speed: n.startsWith("hook") ? 1.08 : 1.0 } }, `vo ${n}`));
  if (what === "music" || what === "all") for (const [n, sections] of Object.entries(MUSIC)) if (want(`${n}.mp3`)) save(`${n}.mp3`, await call("/v1/music?output_format=mp3_44100_128", { composition_plan: { positive_global_styles: GLOBAL, negative_global_styles: NEG, sections }, model_id: "music_v1" }, `music ${n}`));
} catch (e) {
  console.error(String(e.message).replace(KEY, "***"));
  process.exit(1);
}
