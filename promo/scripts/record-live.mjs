// Merekam satu proses nyata di aplikasi (tumpukan smoke): unggah rekaman test case, tunggu pipeline sungguhan, buka hasilnya, klik kutipan.
// Tangkapan layar tajam (JPEG skala piksel penuh, bukan webm Playwright) dengan cap waktu nyata; penanda tahap diambil dari /status.
//   node scripts/record-live.mjs desktop|mobile        (PROBE=1: berhenti sebelum "Start processing")
// Keluaran: .cache/live/<profil>/frames/*.jpg, frames.json, marks.json. Dirakit oleh scripts/build-live.mjs.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { chromium } = createRequire(join(root, "frontend", "package.json"))("@playwright/test");
const BASE = process.env.BASE ?? "http://localhost:3300";
const profile = process.argv[2] ?? "desktop";
const PROFILES = {
  desktop: { viewport: { width: 1280, height: 720 }, dsf: 1.5 },
  mobile: { viewport: { width: 432, height: 768 }, dsf: 2.5 },
};
const P = PROFILES[profile];
if (!P) throw new Error("profil: desktop | mobile");
const AUDIO = join(root, "temp", "rekaman", "synthetic", "rapat-tiga-orang.wav");
if (!existsSync(AUDIO)) throw new Error(`rekaman test case tidak ada: ${AUDIO}`);
const out = join(here, "..", ".cache", "live", profile);
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "frames"), { recursive: true });

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ viewport: P.viewport, deviceScaleFactor: P.dsf, locale: "en-US" });
const login = await context.request.post(`${BASE}/api/auth/login`, { data: { email: "rani@example.test", password: "uji-ui-2026" } });
if (!login.ok()) throw new Error(`login ${login.status()}`);

// kursor dan riak klik (satu-satunya tambahan di halaman; teks keterangan dibuat di Remotion)
await context.addInitScript(() => {
  const css = `#__cur{position:fixed;z-index:2147483647;left:0;top:0;width:26px;height:26px;margin:-4px 0 0 -4px;pointer-events:none;transition:transform .16s ease-out;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
  #__cur.dn{transform:scale(.82)}#__rip{position:fixed;z-index:2147483646;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #ff4f8b;pointer-events:none;opacity:0}`;
  const boot = () => {
    if (document.getElementById("__cur")) return;
    const st = document.createElement("style"); st.textContent = css; document.documentElement.appendChild(st);
    const c = document.createElement("div"); c.id = "__cur";
    c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M5 3l14 8-6.2 1.6L10.4 19 5 3z" fill="#f7f2e7" stroke="#101012" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    const r = document.createElement("div"); r.id = "__rip";
    document.documentElement.append(c, r);
    addEventListener("mousemove", (e) => { c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener("mousedown", (e) => { c.classList.add("dn"); r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"; r.animate([{ opacity: 0.9, transform: "scale(.3)" }, { opacity: 0, transform: "scale(1.5)" }], { duration: 500 }); }, true);
    addEventListener("mouseup", () => c.classList.remove("dn"), true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", boot); else boot();
});

// Cacat aplikasi yang diketahui (di TODO): di rel sempit (<=1100 px) pemilih bahasa terpotong ("Indone…"). Hanya di rekaman ponsel disembunyikan; tak ada fitur yang disembunyikan.
if (profile === "mobile") {
  await context.addInitScript(() => {
    const st = document.createElement("style");
    st.textContent = '[class*="_group"][class*="_locale"]{display:none!important}';
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(st));
  });
}
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const frames = [];
const marks = {};
const now = () => Date.now() / 1000;
const save = () => { writeFileSync(join(out, "frames.json"), JSON.stringify(frames)); writeFileSync(join(out, "marks.json"), JSON.stringify({ profile, meetingId, viewport: P.viewport, dsf: P.dsf, marks }, null, 1)); };
const mark = (name, extra = {}) => { marks[name] = { t: now(), ...extra }; if (frames.length) save(); console.log(`+${(now() - (marks.begin?.t ?? now())).toFixed(1)}s ${name}`); };
// Bingkai: Page.captureScreenshot berulang (skala piksel penuh, 30 fps di 1080p). Screencast CDP dan Playwright hanya memberi ukuran piksel CSS (1280×720), terlalu lembek.
// intervalMs 0 = secepat mungkin; angka besar dipakai saat menunggu pipeline supaya disk dan CPU tak terbuang.
let casting = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cast = (intervalMs) => {
  if (casting) throw new Error("tangkapan sudah berjalan");
  const state = { on: true, done: null };
  state.done = (async () => {
    while (state.on) {
      const t0 = now();
      // batas waktu: tangkapan yang menggantung (misal saat halaman dimuat ulang) dilewati, bukan ditunggu selamanya
      const shot = await Promise.race([cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90, optimizeForSpeed: true, fromSurface: true, clip: { x: 0, y: 0, width: P.viewport.width, height: P.viewport.height, scale: P.dsf } }).catch(() => null), sleep(4000).then(() => null)]);
      if (!shot) { await sleep(100); continue; }
      const t1 = now();
      const file = `${String(frames.length).padStart(6, "0")}.jpg`;
      writeFileSync(join(out, "frames", file), Buffer.from(shot.data, "base64"));
      frames.push({ file, t: (t0 + t1) / 2 });
      if (intervalMs) await sleep(Math.max(0, intervalMs - (now() - t0) * 1000));
    }
  })();
  casting = state;
};
const uncast = async () => {
  if (!casting) return;
  casting.on = false;
  await Promise.race([casting.done, sleep(6000)]);
  casting = null;
};
const nap = (ms) => page.waitForTimeout(ms);
const pointAt = async (loc) => {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("elemen tak terlihat");
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 22 });
};
const click = async (loc) => { await pointAt(loc); await nap(250); await loc.click(); };
const type = async (loc, text) => { await click(loc); await loc.pressSequentially(text, { delay: 45 }); };

let meetingId = 0;
try {
  await page.goto(`${BASE}/`);
  await page.waitForSelector("h1");
  await nap(600);
  cast(0);
  mark("begin");
  await nap(900);

  // 1. buat rapat
  await click(page.getByRole("link", { name: "Record meeting" }));
  await page.waitForURL(/meetings\/new/);
  await nap(500);
  await type(page.getByLabel("Meeting title"), "Sinkron mingguan tim produk");
  await click(page.getByRole("checkbox", { name: /Dimas Pratama/ }));
  await click(page.getByRole("checkbox", { name: /Sari Utami/ }));
  await nap(400);
  await click(page.getByRole("button", { name: "Create meeting" }));
  await page.waitForURL(/meetings\/\d+$/);
  meetingId = Number(/meetings\/(\d+)/.exec(page.url())[1]);
  mark("created", { meetingId });
  await nap(700);

  // 2. unggah rekaman test case
  await click(page.getByRole("radio", { name: "Upload a file" }));
  await nap(500);
  await page.locator('input[type="file"]').setInputFiles(AUDIO);
  await nap(1300);
  mark("file_chosen");
  const start = page.getByRole("button", { name: "Start processing" });
  await pointAt(start);
  if (process.env.PROBE) { console.log("PROBE: siap menekan Start processing"); throw new Error("probe selesai"); }
  await nap(300);
  await start.click();
  mark("start");
  await nap(1500);

  // 3. pipeline nyata: tangkapan jarang, penanda tiap perubahan tahap dari API
  await uncast();
  cast(500);
  let last = "";
  const t0 = now();
  for (;;) {
    const r = await context.request.get(`${BASE}/api/meetings/${meetingId}/status`);
    const s = await r.json();
    const key = `${s.state}:${s.stage ?? ""}`;
    if (key !== last) { mark(`stage:${key}`, { progress: s.progress }); last = key; }
    if (s.state === "done" || s.state === "failed") break;
    if (now() - t0 > 900) throw new Error("pipeline lebih dari 15 menit");
    await nap(1000);
  }
  if (last.startsWith("failed")) throw new Error("pipeline gagal");

  // 4. hasil
  await uncast();
  cast(0);
  await nap(900);
  if (!(await page.getByText(/Recognised · \d+%/).first().isVisible().catch(() => false))) await page.reload();
  await page.getByText(/Recognised · \d+%/).first().waitFor({ timeout: 30000 });
  mark("result");
  await nap(2200);

  // 5. satu kutipan: pemutar melompat ke kalimat sumber dan memutarnya
  const chip = page.getByRole("button", { name: /^\d\d:\d\d · / }).first();
  await chip.waitFor({ timeout: 15000 });
  await pointAt(chip);
  await nap(900);
  const chipName = (await chip.textContent())?.trim();
  await chip.click();
  mark("cite", { chip: chipName });
  await nap(7500);
  mark("end");
} finally {
  await uncast();
  await nap(300);
  save();
  await Promise.race([context.close().then(() => browser.close()), sleep(8000)]).catch(() => {});
  console.log("ok", frames.length, "bingkai", join(out, "marks.json"));
}
process.exit(0);
