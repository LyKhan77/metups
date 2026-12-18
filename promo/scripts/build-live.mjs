// Merakit klip dari bingkai yang direkam scripts/record-live.mjs. Hanya kecepatan yang diatur (setup dipercepat sedikit, menunggu pipeline
// dipercepat banyak, hasil hampir waktu nyata); tak ada bingkai buatan. Menulis juga pemetaan waktu nyata -> waktu klip untuk jam di layar.
//   node scripts/build-live.mjs desktop|mobile
// Keluaran: public/live/live-<profil>.mp4 dan demo/live-<profil>.json (penanda; teks saja, ikut git).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const profile = process.argv[2] ?? "desktop";
const dir = join(here, "..", ".cache", "live", profile);
const { marks, meetingId, viewport, dsf } = JSON.parse(readFileSync(join(dir, "marks.json"), "utf8"));
const frames = JSON.parse(readFileSync(join(dir, "frames.json"), "utf8"));
// panjang tiap bagian di klip akhir (detik); sisanya hasil percepatan
// A = setup, B = menunggu pipeline (dipercepat banyak), C1 = hasil sampai klik kutipan, C2 = setelah klik, waktu nyata (1x) agar sesi sumber sinkron.
const EXCERPT = 4.4; // detik sesi sumber yang diputar setelah klik kutipan
const TARGET = { desktop: { A: 3.0, B: 4.6, C1: 2.2, C2: EXCERPT, HOLD: 0.8 }, mobile: { A: 2.2, B: 3.2, C1: 1.8, C2: EXCERPT, HOLD: 0.2 } }[profile];
const t = (n) => marks[n].t;
const a0 = t("begin");
const b0 = t("start") + 1.2;
const c0 = t("result");
const c1 = t("cite");
if (t("end") < c1 + EXCERPT) throw new Error("rekaman berhenti terlalu cepat setelah klik kutipan");
const segs = [
  { id: "A", from: a0, to: b0 },
  { id: "B", from: b0, to: c0 },
  { id: "C1", from: c0, to: c1 },
  { id: "C2", from: c1, to: c1 + EXCERPT },
].map((s) => ({ ...s, final: TARGET[s.id], speed: (s.to - s.from) / TARGET[s.id] }));

// durasi tiap bingkai = irisan selang tampilnya dengan tiap bagian, dibagi kecepatan bagian itu
const list = [];
let cum = 0;
const mapped = [];
for (const s of segs) {
  const startFinal = cum;
  for (let i = 0; i < frames.length; i++) {
    const a = Math.max(frames[i].t, s.from);
    const b = Math.min(i + 1 < frames.length ? frames[i + 1].t : s.to, s.to);
    if (b <= a) continue;
    list.push({ file: frames[i].file, d: (b - a) / s.speed });
  }
  cum += TARGET[s.id];
  mapped.push({ id: s.id, real: [s.from - a0, s.to - a0], final: [startFinal, cum], speed: Number(s.speed.toFixed(2)) });
}
list.push({ file: list[list.length - 1].file, d: TARGET.HOLD }); // jeda akhir: bingkai terakhir ditahan
cum += TARGET.HOLD;
const PAD = 0.6; // ekor cadangan di luar panjang adegan: Remotion meminta bingkai tepat di ujung klip
list.push({ file: list[list.length - 1].file, d: PAD });
const toFinal = (real) => {
  const r = real - a0;
  for (const m of mapped) if (r >= m.real[0] - 1e-6 && r <= m.real[1] + 1e-6) return m.final[0] + ((r - m.real[0]) / (m.real[1] - m.real[0])) * (m.final[1] - m.final[0]);
  return null;
};

const txt = list.map((x) => `file 'frames/${x.file}'\nduration ${x.d.toFixed(5)}`).join("\n") + `\nfile 'frames/${list[list.length - 1].file}'\n`;
writeFileSync(join(dir, "concat.txt"), txt);
const outDir = join(here, "..", "public", "live");
mkdirSync(outDir, { recursive: true });
const mp4 = join(outDir, `live-${profile}.mp4`);
const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(dir, "concat.txt"), "-t", (cum + PAD).toFixed(3), "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-movflags", "+faststart", mp4], { stdio: "inherit" });
if (r.status !== 0) throw new Error("ffmpeg gagal");

const stages = Object.entries(marks).filter(([k]) => k.startsWith("stage:")).map(([k, v]) => ({ key: k.slice(6), real: v.t - a0, final: toFinal(v.t) }));
const info = {
  profile, meetingId, viewport, dsf,
  duration: cum,
  realTotalProcessing: t("result") - t("start"),
  segments: mapped,
  marks: Object.fromEntries(["begin", "created", "file_chosen", "start", "result", "cite"].map((k) => [k, { real: t(k) - a0, final: toFinal(t(k)) }])),
  cite: marks.cite.chip,
  stages,
};
writeFileSync(join(here, "..", "demo", `live-${profile}.json`), JSON.stringify(info, null, 1));
console.log("ok", mp4, cum.toFixed(2), "dtk;", mapped.map((m) => `${m.id} x${m.speed}`).join(" "));
