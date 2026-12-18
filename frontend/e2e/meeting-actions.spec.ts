import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { admin, apiLogin, createMember, createProcessedMeeting, loginForPage, post, RUN, TINY_WAV, type Account, type Api } from "./helpers";

let owner: Account;
let colleague: Account;
let ownerApi: Api;
let colleagueApi: Api;
let toProcess: number;
let toDiscard: number;

test.beforeAll(async ({ playwright }) => {
  const root = await apiLogin(playwright, admin());
  owner = await createMember(root, `Okta Aksi ${RUN}`);
  colleague = await createMember(root, `Cici Aksi ${RUN}`);
  ownerApi = await apiLogin(playwright, owner);
  colleagueApi = await apiLogin(playwright, colleague);
  toProcess = await interruptedRecording(`Aksi terputus proses ${RUN}`);
  toDiscard = await interruptedRecording(`Aksi terputus buang ${RUN}`);
  // Potongan yang masih masuk dalam 30 detik (jam server) dianggap rekaman yang sedang berjalan; tunggu sampai benar-benar terputus.
  await new Promise((resolve) => setTimeout(resolve, 31_000));
});

const menu = (page: Page) => page.getByRole("button", { name: "Aksi rapat" });
const detail = async (api: Api, id: number) => (await api.ctx.get(`/api/meetings/${id}`)).json();

/** Rapat tanpa audio dengan satu potongan tersimpan di server: rekaman yang terputus. */
async function interruptedRecording(title: string): Promise<number> {
  const meeting = await post(ownerApi, "/api/meetings", { title, started_at: new Date().toISOString(), participant_ids: [] });
  const put = await ownerApi.ctx.put(`/api/meetings/${meeting.id}/chunks/0`, {
    data: fs.readFileSync(TINY_WAV),
    headers: { "X-CSRF-Token": ownerApi.csrf, "Content-Type": "application/octet-stream" },
  });
  expect(put.status()).toBe(204);
  return meeting.id;
}

test("the creator renames a meeting and adds a participant; the participant sees it but gets no actions menu", async ({ page }) => {
  const title = `Aksi ubah ${RUN}`;
  const id = await createProcessedMeeting(ownerApi, title);
  await loginForPage(page, owner);
  await page.goto(`/meetings/${id}`);
  await menu(page).click();
  await page.getByRole("button", { name: "Ubah judul dan peserta" }).click();
  const dialog = page.getByRole("dialog", { name: "Ubah judul dan peserta" });
  await dialog.getByRole("textbox", { name: "Judul rapat" }).fill(`${title} (baru)`);
  await dialog.getByRole("checkbox", { name: new RegExp(`Cici Aksi ${RUN}`) }).check();
  await dialog.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${title} (baru)`);
  await expect(page.getByRole("region", { name: "Peserta" }).or(page.locator("section", { hasText: "Peserta" })).getByText(`Cici Aksi ${RUN}`)).toBeVisible();

  const asColleague = await detail(colleagueApi, id);
  expect(asColleague.meeting.title).toBe(`${title} (baru)`);
  await loginForPage(page, colleague);
  await page.goto(`/meetings/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${title} (baru)`);
  await expect(menu(page)).toHaveCount(0);
});

test("reprocessing replaces the transcript with a fresh one and keeps the meeting readable", async ({ page }) => {
  const id = await createProcessedMeeting(ownerApi, `Aksi proses ulang ${RUN}`);
  const before = (await detail(ownerApi, id)).segments.map((s: { id: number }) => s.id);
  expect(before.length).toBeGreaterThan(0);
  await loginForPage(page, owner);
  await page.goto(`/meetings/${id}`);
  await menu(page).click();
  await page.getByRole("button", { name: "Proses ulang transkrip…" }).click();
  const dialog = page.getByRole("dialog", { name: "Proses ulang rapat ini?" });
  await dialog.getByRole("combobox", { name: "Bahasa rekaman" }).selectOption("id");
  await dialog.getByRole("button", { name: "Proses ulang" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(
      async () => {
        const d = await detail(ownerApi, id);
        const ids: number[] = d.segments.map((s: { id: number }) => s.id);
        return d.meeting.status === "done" && ids.length > 0 && ids.every((x) => !before.includes(x));
      },
      { timeout: 90_000, intervals: [1000] },
    )
    .toBe(true);
  await expect(page.getByText("Selesai", { exact: true })).toBeVisible({ timeout: 30_000 });
});

test("deleting needs the exact title, lands on the list, and removes the meeting for good", async ({ page }) => {
  const title = `Aksi hapus ${RUN}`;
  const id = await createProcessedMeeting(ownerApi, title);
  await loginForPage(page, owner);
  await page.goto(`/meetings/${id}`);
  await menu(page).click();
  await page.getByRole("button", { name: "Hapus rapat…" }).click();
  const dialog = page.getByRole("dialog", { name: `Hapus “${title}”?` });
  const confirm = dialog.getByRole("button", { name: "Hapus permanen" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Ketik judul rapat untuk mengonfirmasi" }).fill(title.toLowerCase());
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Ketik judul rapat untuk mengonfirmasi" }).fill(title);
  await confirm.click();
  await expect(page).toHaveURL(/\/meetings$/);
  await expect(page.getByRole("link", { name: title, exact: true })).toHaveCount(0);
  expect((await ownerApi.ctx.get(`/api/meetings/${id}`)).status()).toBe(404);
});

test("an interrupted recording offers recovery; processing what is stored finishes it", async ({ page }) => {
  const id = toProcess;
  await loginForPage(page, owner);
  await page.goto(`/meetings/${id}`);
  const panel = page.getByRole("region", { name: /Rekaman ini terputus/ });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /sudah diberi tahu/i })).toHaveCount(0); // perekam tak dibuka: tak ada yang bisa menimpa
  await panel.getByRole("button", { name: "Proses yang sudah ada" }).click();
  await expect
    .poll(async () => (await detail(ownerApi, id)).meeting.status, { timeout: 90_000, intervals: [1000] })
    .toBe("done");
});

test("continuing a recording opens the recorder behind a fresh consent, and discarding removes it", async ({ page }) => {
  const id = toDiscard;
  await loginForPage(page, owner);
  await page.goto(`/meetings/${id}`);
  const panel = page.getByRole("region", { name: /Rekaman ini terputus/ });
  await panel.getByRole("button", { name: "Lanjut merekam" }).click();
  await expect(page.getByRole("checkbox", { name: /sudah diberi tahu/i })).toBeVisible();
  await page.reload();
  await page.getByRole("region", { name: /Rekaman ini terputus/ }).getByRole("button", { name: "Buang" }).click();
  await page.getByRole("dialog", { name: "Buang rapat ini?" }).getByRole("button", { name: "Buang rapat" }).click();
  await expect(page).toHaveURL(/\/meetings$/);
  expect((await ownerApi.ctx.get(`/api/meetings/${id}`)).status()).toBe(404);
});

test("a recording that is still receiving chunks offers nothing, and a participant who is not the creator only gets a note", async ({ page }) => {
  const live = await interruptedRecording(`Aksi masih merekam ${RUN}`); // baru saja menerima potongan: dianggap sedang berjalan
  await loginForPage(page, owner);
  await page.goto(`/meetings/${live}`);
  await expect(page.getByText(/masih menerima potongan/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Lanjut merekam|Proses yang sudah ada|Buang/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /sudah diberi tahu/i })).toHaveCount(0);

  await post(ownerApi, `/api/meetings/${live}/finish`, {}); // pembuat sendiri boleh mengakhiri rekamannya
  const shared = await post(ownerApi, "/api/meetings", { title: `Aksi dibagikan ${RUN}`, started_at: new Date().toISOString(), participant_ids: [colleagueApi.me.id] });
  await loginForPage(page, colleague);
  await page.goto(`/meetings/${shared.id}`);
  await expect(page.getByText("Hanya pembuat rapat atau admin yang bisa menambahkan audio ke rapat ini.")).toBeVisible();
  const put = await colleagueApi.ctx.put(`/api/meetings/${shared.id}/chunks/0`, { data: "x", headers: { "X-CSRF-Token": colleagueApi.csrf, "Content-Type": "application/octet-stream" } });
  expect(put.status()).toBe(403); // server menolak, bukan hanya antarmuka
});

test("bulk: select meetings in the table, export them as a zip, then delete them by typing the count", async ({ page }) => {
  const prefix = `Aksi massal ${RUN}`;
  for (const n of [1, 2]) await createProcessedMeeting(ownerApi, `${prefix} ${n}`);
  await loginForPage(page, owner);
  await page.goto(`/meetings?q=${encodeURIComponent(prefix)}`);
  await expect(page.getByRole("link", { name: `${prefix} 1`, exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Pilih semua rapat di halaman ini" }).check();
  const bar = page.getByRole("region", { name: "Aksi untuk rapat terpilih" });
  await expect(bar).toContainText("2 dipilih");

  const [download] = await Promise.all([page.waitForEvent("download"), bar.getByRole("button", { name: "Ekspor .md" }).click()]);
  expect(download.suggestedFilename()).toBe("rapat-metups.zip");
  await expect(page.getByText(/^2 rapat diekspor/)).toBeVisible();

  await bar.getByRole("button", { name: "Hapus…" }).click();
  const dialog = page.getByRole("dialog", { name: "Hapus 2 rapat permanen?" });
  await dialog.getByRole("textbox", { name: /Ketik jumlah rapat/ }).fill("2");
  await dialog.getByRole("button", { name: "Hapus permanen" }).click();
  await expect(page.getByText(/^2 rapat dihapus/)).toBeVisible();
  await expect(page.getByText("Tidak ada rapat yang cocok.")).toBeVisible();
});
