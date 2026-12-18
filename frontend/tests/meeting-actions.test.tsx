import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MeetingPage from "@/app/(app)/meetings/[id]/page";
import { setCsrfToken } from "@/lib/api";
import { MeContext, type Me } from "@/lib/me";
import { jsonResponse } from "./helpers";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "3" }),
  useRouter: () => ({ push: nav.push }),
  usePathname: () => "/meetings/3",
}));

const me = (over: Partial<Me> = {}): Me => ({ id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "member", locale: "id", csrf_token: "t", ...over });
const CREATOR = me();
const ADMIN = me({ id: 9, name: "Admin", role: "admin" });
const OTHER_PARTICIPANT = me({ id: 2, name: "Dimas Pratama" });

const meeting = (over = {}) => ({
  id: 3,
  title: "Review Desain Onboarding",
  started_at: "2026-12-14T07:00:00Z",
  duration_s: 2880,
  status: "done",
  created_by: 1,
  audio_deleted_at: null,
  has_audio: true,
  participants: [
    { id: 1, name: "Rani Wulandari" },
    { id: 2, name: "Dimas Pratama" },
  ],
  ...over,
});
const task = (id: number) => ({ id, text: `Tugas ${id}`, owner_user_id: null, owner_name: null, owner_label: null, due_date: null, done: false, source_segment_ids: [] });
const detail = (m = meeting(), extra: object = {}) => ({ meeting: m, segments: [], clusters: [], summary: null, action_items: [task(1), task(2)], ...extra });
const DIRECTORY = [
  { id: 1, name: "Rani Wulandari", has_voice: true },
  { id: 2, name: "Dimas Pratama", has_voice: false },
  { id: 3, name: "Sari Utami", has_voice: false },
];

type Handler = (body: unknown) => Response | Promise<Response>;

/** fetch palsu menurut "METODE /url"; mencatat setiap panggilan beserta isi JSON-nya. */
function api(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${String(input)}`;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    const handler = routes[key];
    if (!handler) throw new Error(`fetch tak terduga: ${key}`);
    return handler(body);
  });
  return calls;
}

const base = (m = meeting(), extra: object = {}): Record<string, Handler> => ({
  "GET /api/meetings/3": () => jsonResponse(detail(m, extra)),
  "GET /api/meetings/3/status": () => jsonResponse({ state: "done", stage: null, progress: 1, error: null }),
  "GET /api/users": () => jsonResponse(DIRECTORY),
});

function show(who: Me | null = CREATOR) {
  return render(
    <MeContext.Provider value={who}>
      <MeetingPage />
    </MeContext.Provider>,
  );
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Aksi rapat" }));
  return user;
}

beforeEach(() => {
  setCsrfToken("t");
  nav.push.mockClear();
});

// --- menu ---------------------------------------------------------------------------------------

test.each([
  ["the creator", CREATOR, true],
  ["an admin who did not create it", ADMIN, true],
  ["another participant", OTHER_PARTICIPANT, false],
  ["nobody known", null, false],
])("the actions menu is offered to %s: %s", async (_who, user, offered) => {
  api(base());
  show(user);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("button", { name: "Aksi rapat" })).toBe(offered ? screen.getByRole("button", { name: "Aksi rapat" }) : null);
});

test("the menu is a disclosure that lists the new actions and closes with Escape, returning focus to its button", async () => {
  api(base());
  show();
  const user = await openMenu();
  const trigger = screen.getByRole("button", { name: "Aksi rapat" });
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  for (const name of ["Ubah judul dan peserta", "Proses ulang transkrip…", "Hapus rapat…"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("button", { name: "Hapus rapat…" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

// --- ubah judul dan peserta --------------------------------------------------------------------

test("editing saves the title and participants, reloads the meeting and closes the dialog", async () => {
  const calls = api({ ...base(), "PATCH /api/meetings/3": () => jsonResponse(meeting({ title: "Judul baru" })) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Ubah judul dan peserta" }));
  const dialog = await screen.findByRole("dialog", { name: "Ubah judul dan peserta" });
  const title = within(dialog).getByRole("textbox", { name: "Judul rapat" });
  expect(title).toHaveValue("Review Desain Onboarding");
  await user.clear(title);
  await user.type(title, "Judul baru");
  await user.click(await within(dialog).findByRole("checkbox", { name: /Sari Utami/ }));
  await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ubah judul dan peserta" })).not.toBeInTheDocument());
  expect(calls.find((c) => c.key === "PATCH /api/meetings/3")?.body).toEqual({ title: "Judul baru", participant_ids: [1, 2, 3] });
  expect(calls.filter((c) => c.key === "GET /api/meetings/3")).toHaveLength(2);
});

test("a refusal from the server is shown inside the edit dialog and nothing closes", async () => {
  api({ ...base(), "PATCH /api/meetings/3": () => jsonResponse({ detail: "Ada peserta yang tidak ditemukan atau sudah nonaktif." }, 422) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Ubah judul dan peserta" }));
  const dialog = await screen.findByRole("dialog", { name: "Ubah judul dan peserta" });
  await user.click(await within(dialog).findByRole("checkbox", { name: /Sari Utami/ }));
  await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("sudah nonaktif");
  expect(dialog).toBeInTheDocument();
});

test("an empty title is refused before anything is sent", async () => {
  const calls = api(base());
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Ubah judul dan peserta" }));
  const dialog = await screen.findByRole("dialog", { name: "Ubah judul dan peserta" });
  await user.clear(within(dialog).getByRole("textbox", { name: "Judul rapat" }));
  await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
  expect(await within(dialog).findByText("Judul rapat wajib diisi.")).toBeInTheDocument();
  expect(calls.some((c) => c.key.startsWith("PATCH"))).toBe(false);
});

test("when an admin edits, the locked participant is the creator and is not called 'kamu'", async () => {
  api(base());
  show(ADMIN);
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Ubah judul dan peserta" }));
  const dialog = await screen.findByRole("dialog", { name: "Ubah judul dan peserta" });
  const creator = await within(dialog).findByRole("checkbox", { name: /Rani Wulandari/ });
  expect(creator).toBeDisabled();
  expect(within(dialog).getByText(/pembuat/)).toBeInTheDocument();
  expect(within(dialog).queryByText(/· kamu/)).not.toBeInTheDocument();
});

// --- proses ulang ------------------------------------------------------------------------------

test("reprocessing sends the chosen language and the keep-names choice, then reloads", async () => {
  const calls = api({ ...base(), "POST /api/meetings/3/reprocess": () => jsonResponse({ job_id: 5, status: "queued" }, 202) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Proses ulang transkrip…" }));
  const dialog = await screen.findByRole("dialog", { name: "Proses ulang rapat ini?" });
  expect(within(dialog).getByText(/Transkrip dan rekap lama diganti/)).toBeInTheDocument();
  await user.selectOptions(within(dialog).getByRole("combobox", { name: "Bahasa rekaman" }), "en");
  await user.click(within(dialog).getByRole("checkbox", { name: "Pertahankan nama pembicara yang sudah kamu isi" }));
  await user.click(within(dialog).getByRole("button", { name: "Proses ulang" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Proses ulang rapat ini?" })).not.toBeInTheDocument());
  expect(calls.find((c) => c.key === "POST /api/meetings/3/reprocess")?.body).toEqual({ language: "en", keep_speakers: false });
  expect(calls.filter((c) => c.key === "GET /api/meetings/3")).toHaveLength(2);
});

test("the defaults are automatic language and keeping the names", async () => {
  const calls = api({ ...base(), "POST /api/meetings/3/reprocess": () => jsonResponse({ job_id: 5, status: "queued" }, 202) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Proses ulang transkrip…" }));
  const dialog = await screen.findByRole("dialog", { name: "Proses ulang rapat ini?" });
  await user.click(within(dialog).getByRole("button", { name: "Proses ulang" }));
  await waitFor(() => expect(calls.some((c) => c.key === "POST /api/meetings/3/reprocess")).toBe(true));
  expect(calls.find((c) => c.key === "POST /api/meetings/3/reprocess")?.body).toEqual({ language: null, keep_speakers: true });
});

test("a refusal from the server is shown inside the reprocess dialog", async () => {
  api({ ...base(), "POST /api/meetings/3/reprocess": () => jsonResponse({ detail: "Audio rapat ini sudah dihapus sesuai kebijakan retensi." }, 410) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Proses ulang transkrip…" }));
  const dialog = await screen.findByRole("dialog", { name: "Proses ulang rapat ini?" });
  await user.click(within(dialog).getByRole("button", { name: "Proses ulang" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("retensi");
});

test.each([
  ["the audio was removed by retention", { has_audio: false, audio_deleted_at: "2026-12-15T00:00:00Z" }, /audio sudah dihapus/i],
  ["the meeting is still being processed", { status: "processing" }, /selesai diproses/i],
])("reprocessing is disabled with a reason when %s", async (_why, over, reason) => {
  api(base(meeting(over)));
  show();
  await openMenu();
  const item = screen.getByRole("button", { name: /Proses ulang transkrip/ });
  expect(item).toBeDisabled();
  expect(item).toHaveAccessibleDescription(reason);
});

// --- hapus -------------------------------------------------------------------------------------

test("deleting asks to type the exact title and says what goes with the meeting", async () => {
  const calls = api({ ...base(), "DELETE /api/meetings/3": () => jsonResponse(null, 204) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Hapus rapat…" }));
  const dialog = await screen.findByRole("dialog", { name: "Hapus “Review Desain Onboarding”?" });
  expect(dialog).toHaveTextContent("2 tugas");
  expect(dialog).toHaveTextContent("tidak bisa dibatalkan");
  const confirm = within(dialog).getByRole("button", { name: "Hapus permanen" });
  expect(confirm).toBeDisabled();
  const input = within(dialog).getByRole("textbox", { name: "Ketik judul rapat untuk mengonfirmasi" });
  await user.type(input, "review desain");
  expect(confirm).toBeDisabled();
  await user.clear(input);
  await user.type(input, "Review Desain Onboarding");
  expect(confirm).toBeEnabled();
  await user.click(confirm);
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/meetings"));
  expect(calls.find((c) => c.key === "DELETE /api/meetings/3")?.body).toEqual({ confirm_title: "Review Desain Onboarding" });
});

test("a meeting without tasks does not mention tasks in the warning", async () => {
  api(base(meeting(), { action_items: [] }));
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Hapus rapat…" }));
  const dialog = await screen.findByRole("dialog", { name: /^Hapus/ });
  expect(dialog).not.toHaveTextContent(/tugas/);
});

test("a refusal while the meeting is being processed stays in the dialog and nothing navigates", async () => {
  api({ ...base(), "DELETE /api/meetings/3": () => jsonResponse({ detail: "Rapat ini sedang diproses atau menunggu giliran; tunggu sampai selesai sebelum menghapusnya." }, 409) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Hapus rapat…" }));
  const dialog = await screen.findByRole("dialog", { name: /^Hapus/ });
  await user.type(within(dialog).getByRole("textbox", { name: "Ketik judul rapat untuk mengonfirmasi" }), "Review Desain Onboarding");
  await user.click(within(dialog).getByRole("button", { name: "Hapus permanen" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("sedang diproses");
  expect(nav.push).not.toHaveBeenCalled();
});

test("an interrupted recording is discarded without typing its title", async () => {
  const calls = api({ ...base(meeting({ status: "uploading", has_audio: false })), "DELETE /api/meetings/3": () => jsonResponse(null, 204) });
  show();
  const user = await openMenu();
  await user.click(screen.getByRole("button", { name: "Hapus rapat…" }));
  const dialog = await screen.findByRole("dialog", { name: /^Buang/ });
  expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Buang rapat" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/meetings"));
  expect(calls.find((c) => c.key === "DELETE /api/meetings/3")?.body).toEqual({});
});
