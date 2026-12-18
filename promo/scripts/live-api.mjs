// Menyiapkan demo nyata dari rekaman test case (temp/rekaman/synthetic/, di luar git) lewat API tumpukan smoke:
//   node scripts/live-api.mjs enrol   daftarkan ulang suara Rani, Dimas, dan Sari dengan klip pendaftaran test case
//   node scripts/live-api.mjs dry     proses rapat percobaan (menghangatkan model) dan simpan hasilnya ke .cache/live/dry.json
// Sandi akun uji hanya berlaku di tumpukan smoke lokal. Tak ada kunci yang dibaca atau dicetak.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const SYN = join(root, "temp", "rekaman", "synthetic");
const BASE = process.env.BASE ?? "http://localhost:3300";
const PASSWORD = "uji-ui-2026";
const WHO = ["rani", "dimas", "sari"];

async function login(who) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${who}@example.test`, password: PASSWORD }) });
  if (!res.ok) throw new Error(`login ${who}: HTTP ${res.status}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const me = await res.json();
  const call = async (method, path, body, extra = {}) => {
    const r = await fetch(`${BASE}/api${path}`, { method, headers: { cookie, "x-csrf-token": me.csrf_token, ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...extra }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(`${method} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? null : r.json();
  };
  return { me, call };
}
const wav = (p) => new Blob([readFileSync(p)], { type: "audio/wav" });

async function enrol() {
  for (const who of WHO) {
    const { call } = await login(who);
    await call("DELETE", "/voice");
    const form = new FormData();
    form.set("consent", "true");
    for (let i = 1; i <= 3; i++) form.append("files", wav(join(SYN, "enrolment", `${who}-${i}.wav`)), `${who}-${i}.wav`);
    console.log(who, JSON.stringify(await call("POST", "/voice/samples", form)));
  }
}

async function dry() {
  const { me, call } = await login("rani");
  const users = await call("GET", "/users").catch(() => null);
  const ids = (users ?? []).filter((u) => /dimas|sari/i.test(u.name)).map((u) => u.id);
  const m = await call("POST", "/meetings", { title: "Sinkron mingguan tim produk", started_at: new Date().toISOString(), participant_ids: ids });
  const form = new FormData();
  form.append("file", wav(join(SYN, "rapat-tiga-orang.wav")), "rapat-tiga-orang.wav");
  const t0 = Date.now();
  await call("POST", `/meetings/${m.id}/audio`, form);
  let last = "";
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const s = await call("GET", `/meetings/${m.id}/status`);
    const line = JSON.stringify(s);
    if (line !== last) console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s`, line.slice(0, 300));
    last = line;
    const meeting = await call("GET", `/meetings/${m.id}`);
    if (meeting.meeting.status === "done" || meeting.meeting.status === "failed") {
      console.log("selesai", meeting.meeting.status, `${((Date.now() - t0) / 1000).toFixed(1)} dtk`, "user", me.name);
      writeFileSync(join(here, "..", ".cache", "live", "dry.json"), JSON.stringify(meeting, null, 2));
      return;
    }
  }
}

const cmd = process.argv[2];
if (cmd === "enrol") await enrol();
else if (cmd === "dry") await dry();
else console.log("pakai: enrol | dry");
