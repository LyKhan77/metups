// Merekam tutorial pemakaian dari aplikasi sungguhan (tumpukan demo di http://localhost:3300) dengan Playwright, lengkap dengan kursor dan teks langkah.
// Hasilnya video webm di .cache/tutorial/; ubah jadi GIF dengan ffmpeg (lihat scripts/make-gifs.sh).
//   node scripts/record-tutorial.mjs
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { chromium } = createRequire(join(root, "frontend", "package.json"))("@playwright/test");
const BASE = process.env.BASE ?? "http://localhost:3300";
const out = join(here, "..", ".cache", "tutorial");
mkdirSync(out, { recursive: true });
const PROCESSED = process.env.PROCESSED_MEETING ?? "5"; // rapat demo yang sudah diproses, untuk bagian ringkasan dan Comi

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: out, size: { width: 1280, height: 800 } }, locale: "en-US" });
const page = await context.newPage();

// kursor dan teks langkah disuntik ke setiap halaman
await context.addInitScript(() => {
  const css = `
  #__cur{position:fixed;z-index:2147483647;left:0;top:0;width:26px;height:26px;margin:-4px 0 0 -4px;pointer-events:none;transition:transform .18s ease-out;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
  #__cur.dn{transform:scale(.82)}
  #__rip{position:fixed;z-index:2147483646;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #ff4f8b;pointer-events:none;opacity:0}
  #__cap{position:fixed;z-index:2147483647;left:50%;bottom:34px;transform:translateX(-50%);max-width:980px;padding:14px 28px;border-radius:999px;background:rgba(16,16,18,.92);color:#f7f2e7;font:600 24px/1.2 'Inter Tight',system-ui,sans-serif;letter-spacing:-.01em;box-shadow:0 12px 40px rgba(0,0,0,.6),inset 0 0 0 1.5px rgba(239,233,220,.25);transition:opacity .25s;opacity:0;white-space:nowrap}
  #__cap b{color:#ff4f8b;font-family:ui-monospace,Consolas,monospace;margin-right:12px}`;
  const boot = () => {
    if (document.getElementById("__cur")) return;
    const st = document.createElement("style"); st.textContent = css; document.documentElement.appendChild(st);
    const c = document.createElement("div"); c.id = "__cur";
    c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M5 3l14 8-6.2 1.6L10.4 19 5 3z" fill="#f7f2e7" stroke="#101012" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    const r = document.createElement("div"); r.id = "__rip";
    const cap = document.createElement("div"); cap.id = "__cap";
    document.documentElement.append(c, r, cap);
    addEventListener("mousemove", (e) => { c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener("mousedown", (e) => { c.classList.add("dn"); r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px"; r.animate([{ opacity: 0.9, transform: "scale(.3)" }, { opacity: 0, transform: "scale(1.5)" }], { duration: 500 }); }, true);
    addEventListener("mouseup", () => c.classList.remove("dn"), true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", boot); else boot();
});
const caption = (n, text) => page.evaluate(([n, text]) => { const el = document.getElementById("__cap"); if (!el) return; el.innerHTML = n ? `<b>${n}</b>${text}` : text; el.style.opacity = text ? "1" : "0"; }, [n, text]).catch(() => {});
const nap = (ms) => page.waitForTimeout(ms);
const type = async (loc, text) => { await loc.click(); await loc.pressSequentially(text, { delay: 45 }); };

try {
  // 1. masuk
  await page.goto(`${BASE}/login`);
  await page.getByRole("button", { name: "English" }).click();
  await nap(500);
  await caption("1", "Sign in");
  await type(page.getByLabel("Email"), "rani@example.test");
  await type(page.getByLabel("Password"), "uji-ui-2026");
  await nap(300);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${BASE}/`);
  await nap(1200);

  // 2. buat rapat
  await caption("2", "Create a meeting and choose who was there");
  await page.getByRole("link", { name: "Record meeting" }).click();
  await page.waitForURL(/meetings\/new/);
  await type(page.getByLabel("Meeting title"), "Weekly product sync");
  await page.getByRole("checkbox", { name: /Dimas Pratama/ }).check();
  await page.getByRole("checkbox", { name: /Sari Utami/ }).check();
  await nap(700);
  await page.getByRole("button", { name: "Create meeting" }).click();
  await page.waitForURL(/meetings\/\d+$/);
  await nap(1000);

  // 3. unggah (atau rekam) audio
  await caption("3", "Record in the browser, or upload a file");
  await nap(1400);
  await page.getByRole("radio", { name: "Upload a file" }).click();
  await nap(900);
  await page.locator('input[type="file"]').setInputFiles(join(here, "..", "demo", "audio", "sprint-sync.wav"));
  await nap(1500);
  await page.getByRole("button", { name: "Start processing" }).click();
  await nap(800);

  // 4. pemrosesan berjalan; lalu loncat ke rapat yang sama sudah selesai
  await caption("4", "Transcribed on your hardware, speakers recognised, recap written");
  await nap(7000);
  await caption("", "");
  await page.goto(`${BASE}/meetings/${PROCESSED}`);
  await page.waitForSelector("h1");
  await nap(1500);

  // 5. ringkasan berkutip
  await caption("5", "Every claim cites its source");
  await nap(1200);
  const cite = page.getByRole("button", { name: /00:14 · Rani/ }).first();
  if (await cite.count()) {
    await cite.scrollIntoViewIfNeeded();
    await nap(500);
    await cite.click();
    await nap(2600);
  } else {
    await nap(2500);
  }

  // 6. tanya Comi
  await caption("6", "Ask Comi");
  await page.getByRole("link", { name: "Ask Comi" }).click();
  await page.waitForURL(/assistant/);
  await nap(800);
  await page.getByRole("button", { name: /New conversation/ }).click(); // sesi lama (dari uji API) tak boleh ikut terekam
  await nap(700);
  const box = page.getByPlaceholder(/Ask about a meeting/);
  await type(box, "What did we decide about onboarding?");
  await nap(300);
  await box.press("Enter");
  await page.waitForTimeout(9000);
  await caption("", "");
  await nap(500);
} finally {
  await context.close();
  await browser.close();
  const vids = readdirSync(out).filter((f) => f.endsWith(".webm")).sort();
  if (vids.length) renameSync(join(out, vids[vids.length - 1]), join(out, "tutorial-app.webm"));
  console.log("ok", join(out, "tutorial-app.webm"));
}
