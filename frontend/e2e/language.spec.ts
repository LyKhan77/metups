import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { admin, apiLogin, createMember, createProcessedMeeting, loginForPage, type Account } from "./helpers";

let member: Account; // akun yang sudah berbahasa English sejak awal
let saver: Account; // akun yang memilih bahasa lewat UI di uji kedua

test.beforeAll(async ({ playwright }) => {
  const root = await apiLogin(playwright, admin());
  member = await createMember(root, "Lee English");
  const owner = await apiLogin(playwright, member);
  const patched = await owner.ctx.patch("/api/me", { data: { locale: "en" }, headers: { "X-CSRF-Token": owner.csrf } });
  expect(patched.ok()).toBeTruthy();
  await createProcessedMeeting(owner, "English lane meeting");
  saver = await createMember(root, "Lee Saver");
});

async function serious(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity)); // transisi warna yang belum selesai membuat kontras terbaca di tengah jalan; animasi tak berujung (Comi) dilewati
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
}

test("sign-in page: choosing English changes the text, <html lang> and survives a reload; axe is clean in both languages", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  expect(await serious(page)).toEqual([]);

  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Welcome." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await serious(page)).toEqual([]);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en"); // kuki dibaca server: tanpa kedipan bahasa Indonesia
  await expect(page.getByRole("heading", { name: "Welcome." })).toBeVisible();
});

test("signed in: the language is saved on the account and the main screens have no serious axe violations in English", async ({ page, playwright }) => {
  await loginForPage(page, saver);
  await page.goto("/");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("link", { name: "Meetings" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Hello,/ })).toBeVisible();

  const api = await apiLogin(playwright, saver);
  await expect.poll(async () => (await (await api.ctx.get("/api/me")).json()).locale).toBe("en");

  for (const path of ["/", "/meetings", "/meetings/new", "/assistant", "/voice"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await serious(page), path).toEqual([]);
  }
});

test("a fresh browser signing in with an English account gets English without choosing again", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(member.email);
  await page.getByLabel("Kata sandi").fill(member.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("heading", { name: /^Hello,/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await context.close();
});

test("the meeting page reads English: transcript heading, speaker label and the summary note", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/meetings");
  await expect(page.getByRole("heading", { name: "Meetings" })).toBeVisible();
  await page.getByRole("link", { name: "English lane meeting" }).first().click();
  await expect(page.getByText(/Speaker 1|Speaker \?/).first()).toBeVisible();
  await expect(page.getByText("Pembicara")).toHaveCount(0);
});
