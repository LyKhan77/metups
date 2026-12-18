import { expect, type APIRequestContext, type Page, type PlaywrightWorkerArgs } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TINY_WAV = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend/tests/fixtures/tiny.wav");
export const RUN = Date.now().toString(36);

export type Account = { email: string; password: string; name: string };
export type Api = { ctx: APIRequestContext; csrf: string; me: { id: number } };

export const admin = (): Account => ({ email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD!, name: "Admin E2E" });

const baseURL = () => process.env.E2E_BASE_URL ?? "http://localhost:3000";

/** Sesi API (cookie dan CSRF) untuk menyiapkan data tanpa melewati UI. */
export async function apiLogin(playwright: PlaywrightWorkerArgs["playwright"], who: Account): Promise<Api> {
  const ctx = await playwright.request.newContext({ baseURL: baseURL(), ignoreHTTPSErrors: true });
  const res = await ctx.post("/api/auth/login", { data: { email: who.email, password: who.password } });
  expect(res.ok(), `login ${who.email}`).toBeTruthy();
  const me = await res.json();
  return { ctx, csrf: me.csrf_token, me };
}

export async function post(api: Api, url: string, data: unknown) {
  const res = await api.ctx.post(url, { data, headers: { "X-CSRF-Token": api.csrf } });
  expect(res.ok(), `${url}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

export async function createMember(adminApi: Api, name: string): Promise<Account> {
  const account = { name, email: `${name.toLowerCase().replace(/\W+/g, "-")}-${RUN}@example.test`, password: `sandi-${RUN}-Aa1` };
  await post(adminApi, "/api/admin/users", { ...account, role: "member" });
  return account;
}

/** Rapat bertanggal hari ini yang sudah selesai diproses (lewat API). */
export async function createProcessedMeeting(api: Api, title: string, participantIds: number[] = []): Promise<number> {
  const meeting = await post(api, "/api/meetings", { title, started_at: new Date().toISOString(), participant_ids: participantIds });
  const up = await api.ctx.post(`/api/meetings/${meeting.id}/audio`, {
    multipart: { file: { name: "tiny.wav", mimeType: "audio/wav", buffer: fs.readFileSync(TINY_WAV) } },
    headers: { "X-CSRF-Token": api.csrf },
  });
  expect(up.status(), await up.text()).toBe(202);
  await expect
    .poll(async () => (await (await api.ctx.get(`/api/meetings/${meeting.id}/status`)).json()).state, { timeout: 90_000, intervals: [1000] })
    .toBe("done");
  return meeting.id;
}

export async function loginViaUi(page: Page, who: Account) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Kata sandi").fill(who.password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("heading", { name: /^Halo,/ })).toBeVisible();
}

/** Masuk lewat API dan bawa cookie-nya ke halaman (lebih cepat dari formulir untuk uji yang bukan tentang login). */
export async function loginForPage(page: Page, who: Account) {
  const res = await page.request.post("/api/auth/login", { data: { email: who.email, password: who.password } });
  expect(res.ok()).toBeTruthy();
}

/** Tanggal hari ini di Jakarta sebagai DD-MM-YYYY (cara orang menulisnya dalam pertanyaan). */
export function todayJakarta(): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("day")}-${get("month")}-${get("year")}`;
}

export async function askComi(page: Page, question: string) {
  await page.goto("/assistant");
  const box = page.getByRole("textbox", { name: "Pertanyaan untuk Comi" });
  await box.fill(question);
  await box.press("Enter");
}
