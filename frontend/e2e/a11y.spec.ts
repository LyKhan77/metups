import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import { admin, apiLogin, createMember, createProcessedMeeting, loginForPage, post, TINY_WAV, type Account, type Api } from "./helpers";

let member: Account;
let meetingId: number;
let ownerApi: Api;
let interrupted: number;

test.beforeAll(async ({ playwright }) => {
  const root = await apiLogin(playwright, admin());
  member = await createMember(root, "Sari A11y");
  const owner = await apiLogin(playwright, member);
  ownerApi = owner;
  meetingId = await createProcessedMeeting(owner, "Rapat aksesibilitas");
  const broken = await post(owner, "/api/meetings", { title: "Rekaman terputus a11y", started_at: new Date().toISOString(), participant_ids: [] });
  await owner.ctx.put(`/api/meetings/${broken.id}/chunks/0`, { data: fs.readFileSync(TINY_WAV), headers: { "X-CSRF-Token": owner.csrf, "Content-Type": "application/octet-stream" } });
  interrupted = broken.id;
  await new Promise((resolve) => setTimeout(resolve, 31_000)); // lewati jendela "rekaman masih berjalan" (30 detik, jam server)
});

/** Pelanggaran serius dan kritis menurut aturan WCAG 2.x A dan AA. */
async function serious(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
}

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
}

test("control: the checker really finds serious problems (so the passes below mean something)", async ({ page }) => {
  await page.setContent('<main><button></button><img src="x.png"><p style="color:#777;background:#888">teks kontras rendah</p></main>');
  const ids = (await serious(page)).map((v) => v.id);
  expect(ids).toEqual(expect.arrayContaining(["button-name", "image-alt", "color-contrast"]));
});

test("login screen has no serious violations", async ({ page }) => {
  await page.goto("/login");
  await settled(page);
  expect(await serious(page)).toEqual([]);
});

for (const [name, path] of [
  ["Beranda", "/"],
  ["Rapat", "/meetings"],
  ["Rekam rapat baru", "/meetings/new"],
  ["Tanya Comi", "/assistant"],
  ["Suara saya", "/voice"],
] as const) {
  test(`${name} has no serious violations`, async ({ page }) => {
    await loginForPage(page, member);
    await page.goto(path);
    await settled(page);
    expect(await serious(page)).toEqual([]);
  });
}

test("Rapat at phone width has no serious violations and does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginForPage(page, member);
  await page.goto("/meetings");
  await expect(page.getByRole("link", { name: "Rapat aksesibilitas" })).toBeVisible();
  await settled(page);
  expect(await serious(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("meeting detail has no serious violations", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto(`/meetings/${meetingId}`);
  await expect(page.getByRole("article", { name: "Rekap rapat" })).toBeVisible();
  await settled(page);
  expect(await serious(page)).toEqual([]);
});

test("Tanya Comi with an answer on screen has no serious violations", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/assistant");
  const box = page.getByRole("textbox", { name: "Pertanyaan untuk Comi" });
  await box.fill("Apa hasil rapat hari ini?");
  await box.press("Enter");
  await expect(page.getByRole("log", { name: "Percakapan dengan Comi" })).toContainText("demo", { timeout: 30_000 });
  await settled(page);
  expect(await serious(page)).toEqual([]);
});

for (const tab of ["Model AI", "Penyimpanan", "Anggota"]) {
  test(`admin settings, tab ${tab}, has no serious violations`, async ({ page }) => {
    await loginForPage(page, admin());
    await page.goto("/admin");
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await settled(page);
    expect(await serious(page)).toEqual([]);
  });
}

test("meeting detail with the actions menu and each of its dialogs open has no serious violations", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto(`/meetings/${meetingId}`);
  await page.getByRole("button", { name: "Aksi rapat" }).click();
  await settled(page);
  expect(await serious(page)).toEqual([]);
  for (const [item, dialog] of [
    ["Ubah judul dan peserta", "Ubah judul dan peserta"],
    ["Proses ulang transkrip…", "Proses ulang rapat ini?"],
    ["Hapus rapat…", /^Hapus/],
  ] as const) {
    await page.getByRole("button", { name: item }).click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await settled(page);
    expect(await serious(page), item).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Aksi rapat" }).click();
  }
});

test("the recovery panel for an interrupted recording has no serious violations", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto(`/meetings/${interrupted}`);
  await expect(page.getByRole("region", { name: /Rekaman ini terputus/ })).toBeVisible();
  await settled(page);
  expect(await serious(page)).toEqual([]);
});

test("Rapat with rows selected and the bulk delete dialog open has no serious violations, also at phone width", async ({ page }) => {
  await loginForPage(page, member);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/meetings");
    // Di layar sempit kepala tabel tersembunyi (tampilan kartu), jadi pilih satu baris: berlaku di kedua lebar.
    await page.getByRole("checkbox", { name: "Pilih Rapat aksesibilitas" }).check();
    await expect(page.getByRole("region", { name: "Aksi untuk rapat terpilih" })).toBeVisible();
    await settled(page);
    expect(await serious(page), `${width}px bilah aksi`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}px tanpa gulir samping`).toBe(true);
    await page.getByRole("button", { name: "Hapus…" }).click();
    await expect(page.getByRole("dialog", { name: /permanen\?$/ })).toBeVisible();
    expect(await serious(page), `${width}px dialog`).toEqual([]);
    await page.keyboard.press("Escape");
  }
});
