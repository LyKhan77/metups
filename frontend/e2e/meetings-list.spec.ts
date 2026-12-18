import { expect, test } from "@playwright/test";
import { admin, apiLogin, createMember, createProcessedMeeting, loginForPage, post, RUN, type Account } from "./helpers";

let member: Account;
const T = { anggaran: `Anggaran Q1 ${RUN}`, sinkron: `Sinkron Mingguan ${RUN}`, draf: `Draf tanpa audio ${RUN}` };

test.beforeAll(async ({ playwright }) => {
  const root = await apiLogin(playwright, admin());
  member = await createMember(root, "Dewi Daftar");
  const owner = await apiLogin(playwright, member);
  await createProcessedMeeting(owner, T.anggaran);
  await createProcessedMeeting(owner, T.sinkron);
  await post(owner, "/api/meetings", { title: T.draf, started_at: new Date().toISOString(), participant_ids: [] }); // tanpa audio
});

const link = (page: import("@playwright/test").Page, title: string) => page.getByRole("link", { name: title, exact: true });

test("Rapat in the sidebar opens the list; searching narrows it and the URL carries the search", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Utama" }).getByRole("link", { name: "Rapat" }).click();
  await expect(page).toHaveURL(/\/meetings$/);
  await expect(page.getByRole("heading", { level: 1, name: "Rapat" })).toBeVisible();
  for (const title of Object.values(T)) await expect(link(page, title)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Utama" }).getByRole("link", { name: "Rapat" })).toHaveAttribute("aria-current", "page");

  await page.getByRole("searchbox", { name: "Cari rapat" }).fill("Anggaran Q1");
  await expect(page).toHaveURL(/q=Anggaran\+Q1|q=Anggaran%20Q1/);
  await expect(link(page, T.anggaran)).toBeVisible();
  await expect(link(page, T.sinkron)).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("dari 1 rapat");
});

test("search also looks inside the transcript, and only in meetings that have one", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/meetings?q=%28demo%29"); // setiap kalimat transkrip demo berakhir "(demo)"
  await expect(link(page, T.anggaran)).toBeVisible();
  await expect(link(page, T.sinkron)).toBeVisible();
  await expect(link(page, T.draf)).toHaveCount(0);
});

test("status filter, empty result, clearing, and sorting by title", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/meetings");
  await page.getByRole("combobox", { name: "Status" }).selectOption("failed");
  await expect(page.getByText("Tidak ada rapat yang cocok.")).toBeVisible();
  await page.getByRole("button", { name: "Hapus saringan" }).click();
  await expect(link(page, T.anggaran)).toBeVisible();
  await expect(page).toHaveURL(/\/meetings$/);

  await page.getByRole("combobox", { name: "Status" }).selectOption("uploading");
  await expect(link(page, T.draf)).toBeVisible();
  await expect(link(page, T.anggaran)).toHaveCount(0);
  await page.getByRole("button", { name: "Atur ulang" }).click();

  await page.getByRole("columnheader", { name: /Judul/ }).getByRole("button").click();
  await expect(page).toHaveURL(/sort=title/);
  // URL berubah seketika, daftarnya menyusul setelah dimuat ulang: tunggu sampai urutannya benar, bukan baca sekali.
  await expect
    .poll(async () => {
      const titles = await page.getByRole("table", { name: "Daftar rapat" }).getByRole("link").allTextContents();
      const ours = titles.filter((t) => Object.values(T).includes(t));
      return ours.length === Object.values(T).length && JSON.stringify(ours) === JSON.stringify([...ours].sort((a, b) => a.localeCompare(b, "id")));
    })
    .toBe(true);
});

test("a row opens the meeting, and Back returns to the same filters", async ({ page }) => {
  await loginForPage(page, member);
  await page.goto("/meetings?q=Sinkron");
  await link(page, T.sinkron).click();
  await expect(page).toHaveURL(/\/meetings\/\d+$/);
  await page.goBack();
  await expect(page).toHaveURL(/q=Sinkron/);
  await expect(page.getByRole("searchbox", { name: "Cari rapat" })).toHaveValue("Sinkron");
  await expect(link(page, T.sinkron)).toBeVisible();
});

test("another member sees none of these meetings in the list or in its search", async ({ page, playwright }) => {
  const root = await apiLogin(playwright, admin());
  const stranger = await createMember(root, "Tamu Asing");
  await loginForPage(page, stranger);
  await page.goto("/meetings?q=%28demo%29");
  await expect(page.getByText(/Belum ada rapat|Tidak ada rapat yang cocok/)).toBeVisible();
  await expect(link(page, T.anggaran)).toHaveCount(0);
});
