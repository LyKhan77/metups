import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MeetingsPage from "@/app/(app)/meetings/page";
import { setCsrfToken } from "@/lib/api";
import { downloadBlob } from "@/lib/download";
import type { MeetingListItem } from "@/lib/types";
import { jsonResponse } from "./helpers";

vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn() }));

const item = (id: number): MeetingListItem => ({
  id,
  title: `Rapat ${id}`,
  started_at: "2026-12-14T07:00:00Z",
  duration_s: 600,
  status: "done",
  created_by: 1,
  audio_deleted_at: null,
  has_audio: true,
  participants: [{ id: 1, name: "Rani Wulandari" }],
  recap: "Ringkas.",
  decision_count: 0,
  task_count: 0,
  unnamed_speakers: 0,
});
const ITEMS = [1, 2, 3].map(item);

type Handler = (body: unknown) => Response | Promise<Response>;

/** fetch palsu: daftar rapat (dengan X-Total-Count) plus rute lain menurut "METODE /url". */
function api(routes: Record<string, Handler> = {}, items: MeetingListItem[] = ITEMS) {
  const calls: { key: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://x");
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${url.pathname}`;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    if (key === "GET /api/meetings") return new Response(JSON.stringify(items), { headers: { "content-type": "application/json", "X-Total-Count": String(items.length) } });
    if (key === "GET /api/users") return jsonResponse([{ id: 1, name: "Rani Wulandari", has_voice: true }]);
    if (/^GET \/api\/meetings\/\d+\/status$/.test(key)) return jsonResponse({ state: "none", stage: null, progress: 0, error: null });
    const handler = routes[key];
    if (!handler) throw new Error(`fetch tak terduga: ${key}`);
    return handler(body);
  });
  return calls;
}

const table = () => screen.findByRole("table", { name: "Daftar rapat" });
const pick = async (user: ReturnType<typeof userEvent.setup>, ...titles: string[]) => {
  for (const t of titles) await user.click(await screen.findByRole("checkbox", { name: `Pilih ${t}` }));
};

beforeEach(() => {
  setCsrfToken("t");
  window.history.pushState({}, "", "/meetings");
  vi.mocked(downloadBlob).mockClear();
});

test("every row can be picked and there is a select-all, but no action bar until something is picked", async () => {
  api();
  render(<MeetingsPage />);
  await table();
  for (const i of [1, 2, 3]) expect(screen.getByRole("checkbox", { name: `Pilih Rapat ${i}` })).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Pilih semua rapat di halaman ini" })).not.toBeChecked();
  expect(screen.queryByRole("region", { name: "Aksi untuk rapat terpilih" })).not.toBeInTheDocument();
});

test("picking shows how many are selected; select-all is indeterminate for a partial pick and clears with Batal pilih", async () => {
  api();
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1", "Rapat 2");
  const bar = screen.getByRole("region", { name: "Aksi untuk rapat terpilih" });
  expect(within(bar).getByText("2 dipilih")).toBeInTheDocument();
  const all = screen.getByRole("checkbox", { name: "Pilih semua rapat di halaman ini" }) as HTMLInputElement;
  expect(all.indeterminate).toBe(true);
  await user.click(all);
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(4); // tiga baris + pilih semua
  expect(within(bar).getByText("3 dipilih")).toBeInTheDocument();
  await user.click(all);
  expect(screen.queryByRole("region", { name: "Aksi untuk rapat terpilih" })).not.toBeInTheDocument();
  await pick(user, "Rapat 3");
  await user.click(screen.getByRole("button", { name: "Batal pilih" }));
  expect(screen.getByRole("checkbox", { name: "Pilih Rapat 3" })).not.toBeChecked();
});

test("changing the sort order loads a new list and drops the selection", async () => {
  api();
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1");
  await user.click(screen.getByRole("button", { name: /Judul/ }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Aksi untuk rapat terpilih" })).not.toBeInTheDocument());
  expect(screen.getByRole("checkbox", { name: "Pilih Rapat 1" })).not.toBeChecked();
});

// --- ekspor -------------------------------------------------------------------------------------

const zip = (skipped = 0) =>
  new Response(new Uint8Array([122, 105, 112]), { // byte biasa: Blob jsdom tidak diterima Response di Node 22
    headers: { "content-type": "application/zip", "X-Exported-Count": String(2 - skipped), "X-Skipped-Count": String(skipped) } });

test("export downloads the zip of the picked meetings and says how many were included", async () => {
  const calls = api({ "POST /api/meetings/bulk/export": () => zip() });
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1", "Rapat 3");
  await user.click(screen.getByRole("button", { name: "Ekspor .md" }));
  await waitFor(() => expect(downloadBlob).toHaveBeenCalled());
  expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe("rapat-metups.zip");
  expect(calls.find((c) => c.key === "POST /api/meetings/bulk/export")?.body).toEqual({ ids: [1, 3] });
  expect(await screen.findByText("2 rapat diekspor.")).toBeInTheDocument();
});

test("skipped meetings are reported and the note inside the zip is mentioned", async () => {
  api({ "POST /api/meetings/bulk/export": () => zip(1) });
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1", "Rapat 2");
  await user.click(screen.getByRole("button", { name: "Ekspor .md" }));
  expect(await screen.findByText(/1 rapat diekspor\. 1 dilewati.*_dilewati\.txt/)).toBeInTheDocument();
});

test("when nothing can be exported the server's reason is shown and nothing is downloaded", async () => {
  api({ "POST /api/meetings/bulk/export": () => jsonResponse({ detail: "Tak satu pun rapat yang dipilih punya rekap untuk diekspor." }, 404) });
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1");
  await user.click(screen.getByRole("button", { name: "Ekspor .md" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("punya rekap");
  expect(downloadBlob).not.toHaveBeenCalled();
});

// --- hapus --------------------------------------------------------------------------------------

test("deleting names what goes, asks for the count, then reports what was deleted and skipped and reloads the list", async () => {
  const calls = api({
    "POST /api/meetings/bulk/delete": () => jsonResponse({ deleted: [1, 2], skipped: [{ id: 3, reason: "Hanya pembuat rapat atau admin yang boleh mengubah, memproses ulang, atau menghapus rapat ini." }] }),
  });
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1", "Rapat 2", "Rapat 3");
  await user.click(screen.getByRole("button", { name: "Hapus…" }));
  const dialog = await screen.findByRole("dialog", { name: "Hapus 3 rapat permanen?" });
  for (const i of [1, 2, 3]) expect(within(dialog).getByText(`Rapat ${i}`)).toBeInTheDocument();
  expect(dialog).toHaveTextContent("tidak bisa dibatalkan");
  const confirm = within(dialog).getByRole("button", { name: "Hapus permanen" });
  expect(confirm).toBeDisabled();
  const input = within(dialog).getByRole("textbox", { name: "Ketik jumlah rapat (3) untuk mengonfirmasi" });
  await userEvent.setup().type(input, "2");
  expect(confirm).toBeDisabled();
  await userEvent.setup().type(input, "{Backspace}3");
  expect(confirm).toBeEnabled();
  await userEvent.setup().click(confirm);
  expect(await screen.findByText(/2 rapat dihapus\. 1 dilewati/)).toBeInTheDocument();
  expect(screen.getByText(/Rapat 3.*Hanya pembuat/)).toBeInTheDocument();
  expect(calls.find((c) => c.key === "POST /api/meetings/bulk/delete")?.body).toEqual({ ids: [1, 2, 3], confirm_count: 3 });
  expect(calls.filter((c) => c.key === "GET /api/meetings")).toHaveLength(2);
  expect(screen.queryByRole("region", { name: "Aksi untuk rapat terpilih" })).not.toBeInTheDocument();
});

test("a long selection lists the first titles and counts the rest", async () => {
  api({}, Array.from({ length: 8 }, (_, i) => item(i + 1)));
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await user.click(screen.getByRole("checkbox", { name: "Pilih semua rapat di halaman ini" }));
  await user.click(screen.getByRole("button", { name: "Hapus…" }));
  const dialog = await screen.findByRole("dialog", { name: "Hapus 8 rapat permanen?" });
  expect(within(dialog).getByText("Rapat 5")).toBeInTheDocument();
  expect(within(dialog).queryByText("Rapat 6")).not.toBeInTheDocument();
  expect(dialog).toHaveTextContent("dan 3 lainnya");
});

test("a refusal stays inside the delete dialog and the selection is kept", async () => {
  api({ "POST /api/meetings/bulk/delete": () => jsonResponse({ detail: "Jumlah yang diketik tidak sama dengan jumlah rapat yang dipilih; tidak ada yang dihapus." }, 422) });
  render(<MeetingsPage />);
  const user = userEvent.setup();
  await table();
  await pick(user, "Rapat 1");
  await user.click(screen.getByRole("button", { name: "Hapus…" }));
  const dialog = await screen.findByRole("dialog", { name: "Hapus 1 rapat permanen?" });
  await userEvent.setup().type(within(dialog).getByRole("textbox"), "1");
  await userEvent.setup().click(within(dialog).getByRole("button", { name: "Hapus permanen" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("tidak ada yang dihapus");
  expect(screen.getByRole("checkbox", { name: "Pilih Rapat 1" })).toBeChecked();
});
