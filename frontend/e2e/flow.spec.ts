import { expect, test } from "@playwright/test";
import { admin, apiLogin, askComi, createMember, createProcessedMeeting, loginForPage, loginViaUi, TINY_WAV, todayJakarta, type Account } from "./helpers";

let dimas: Account;
let other: Account;
let secretMeeting: number;

test.beforeAll(async ({ playwright }) => {
  const root = await apiLogin(playwright, admin());
  dimas = await createMember(root, "Dimas E2E");
  other = await createMember(root, "Budi E2E");
  const owner = await apiLogin(playwright, other);
  secretMeeting = await createProcessedMeeting(owner, "Rapat rahasia Budi");
});

test("golden path: login, upload, status, recap, citation, ask Comi", async ({ page }) => {
  await loginViaUi(page, dimas);

  await page.goto("/meetings/new");
  await page.getByLabel("Judul rapat").fill("Sinkron Mingguan");
  await page.getByRole("button", { name: "Buat rapat" }).click();
  await expect(page.getByRole("heading", { name: "Sinkron Mingguan" })).toBeVisible();

  await page.getByRole("radio", { name: "Unggah file" }).click();
  await page.locator('input[type="file"]').setInputFiles(TINY_WAV);
  await page.getByRole("button", { name: "Mulai proses" }).click();
  await expect(page.getByText("Selesai", { exact: true }).first()).toBeVisible({ timeout: 90_000 });

  const recap = page.getByRole("article", { name: "Rekap rapat" });
  await expect(recap).toBeVisible();
  await recap.getByRole("button", { name: /\d\d:\d\d/ }).first().click();
  await expect(page.locator('[data-segment][class*="_on"]').first()).toBeVisible();

  await askComi(page, `Apa hasil rapat tanggal ${todayJakarta()}?`);
  await expect(page.getByText(/Contoh jawaban \(demo\)/)).toBeVisible();
  await expect(page.getByRole("log", { name: "Percakapan dengan Comi" }).getByRole("link", { name: /\d\d:\d\d/ }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Comi/ })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Sumber jawaban" }).getByRole("link", { name: /Sinkron Mingguan/ })).toBeVisible();
});

test("a citation opens the meeting at that moment without playing", async ({ page }) => {
  await loginForPage(page, dimas);
  await askComi(page, `Apa hasil rapat tanggal ${todayJakarta()}?`);
  const chip = page.getByRole("log", { name: "Percakapan dengan Comi" }).getByRole("link", { name: /\d\d:\d\d/ }).first();
  await chip.click();
  await expect(page).toHaveURL(/\/meetings\/\d+\?t=\d+/);
  await expect(page.getByRole("article", { name: "Rekap rapat" })).toBeVisible();
  expect(await page.evaluate(() => (document.querySelector("audio") as HTMLAudioElement | null)?.paused)).toBe(true);
});

test("date with no meetings gets an honest answer", async ({ page }) => {
  await loginForPage(page, dimas);
  await askComi(page, "Apa hasil rapat tanggal 01-01-2020?");
  await expect(page.getByText("Tidak ada rapat pada Rabu, 01-01-2020.")).toBeVisible();
  await expect(page.getByRole("log", { name: "Percakapan dengan Comi" }).getByRole("alert")).toHaveCount(0); // bukan layar galat
});

test("non-participant cannot open a meeting and sees nothing of it in Comi", async ({ page }) => {
  await loginForPage(page, dimas);
  await page.goto(`/meetings/${secretMeeting}`);
  await expect(page.getByText(/tidak ditemukan/i)).toBeVisible();
  await expect(page.getByText("Rapat rahasia Budi")).toHaveCount(0);

  await askComi(page, "Apa isi rapat milik Budi?");
  // Percakapan terakhir ikut dimuat, jadi periksa hanya jawaban yang baru.
  const answer = page.getByRole("log", { name: "Percakapan dengan Comi" }).locator("[data-status]").last();
  await expect(answer).toContainText("Aku tidak menemukan", { timeout: 20_000 });
  await expect(answer).not.toContainText("(demo)"); // tak ada isi rapat orang lain
  await expect(answer.getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Sumber jawaban" })).not.toContainText("Rapat rahasia Budi");
});

test("a member is sent away from the admin settings", async ({ page }) => {
  await loginForPage(page, dimas);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("tab", { name: "Model AI" })).toHaveCount(0);
});

test("an admin sees the settings tabs and the member list", async ({ page }) => {
  await loginForPage(page, admin());
  await page.goto("/admin");
  await expect(page.getByRole("tab", { name: "Penyimpanan" })).toBeVisible();
  await page.getByRole("tab", { name: "Anggota" }).click();
  await expect(page.getByRole("table", { name: "Daftar anggota" }).getByText(dimas.email)).toBeVisible();
});

test("signing out ends the session", async ({ page }) => {
  await loginViaUi(page, dimas);
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});
