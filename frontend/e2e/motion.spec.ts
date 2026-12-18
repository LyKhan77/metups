import { expect, test } from "@playwright/test";
import { admin, apiLogin, createMember, loginForPage, type Account } from "./helpers";

let member: Account;

test.beforeAll(async ({ playwright }) => {
  member = await createMember(await apiLogin(playwright, admin()), "Rani Motion");
});

const running = (page: import("@playwright/test").Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);

test("by default Comi moves (the control for the test below)", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/assistant");
  await expect(page.getByRole("img", { name: /Comi/ })).toBeVisible();
  await expect.poll(() => running(page)).toBeGreaterThan(0);
});

test("reduced motion stops Comi animation on every screen that shows her", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await loginForPage(page, member);
  for (const path of ["/assistant", "/"]) {
    await page.goto(path);
    await expect(page.getByRole("img", { name: /Comi/ })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await running(page), path).toBe(0);
  }
  await context.close();
});

test("reduced motion also holds while she is answering", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await loginForPage(page, member);
  await page.goto("/assistant");
  const box = page.getByRole("textbox", { name: "Pertanyaan untuk Comi" });
  await box.fill("Apa hasil rapat hari ini?");
  await box.press("Enter");
  await expect(page.getByRole("log", { name: "Percakapan dengan Comi" })).toContainText("rapat", { timeout: 30_000 });
  expect(await running(page)).toBe(0);
  await context.close();
});
