import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NewMeetingPage from "@/app/(app)/meetings/new/page";
import { setCsrfToken } from "@/lib/api";
import { MeContext } from "@/lib/me";
import { jsonResponse } from "./helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/meetings/new" }));

const me = { id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin" as const, locale: "id" as const, csrf_token: "t" };
const directory = [
  { id: 1, name: "Rani Wulandari", has_voice: true },
  { id: 2, name: "Dimas Pratama", has_voice: false },
];
const created = { id: 9, title: "Rapat produk", started_at: "2026-12-14T03:00:00Z", duration_s: null, status: "uploading", created_by: 1, audio_deleted_at: null, participants: [] };

type Reply = Response | Promise<Response>;

/** Menjawab panggilan API menurut urutan, kecuali /api/privacy yang dijawab `privacy` agar urutan lain tak bergeser. */
function chain(replies: Reply[], privacy: () => Response | Promise<Response> = () => jsonResponse({ llm_is_local: true })) {
  const queue = [...replies];
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/privacy") return privacy();
    const next = queue.shift();
    if (!next) throw new Error(`fetch tak terduga: ${String(input)}`);
    return next;
  });
}
const calls = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.filter((c: unknown[]) => String(c[0]) !== "/api/privacy");
const bodyOf = (spy: ReturnType<typeof vi.spyOn>, call: number) => JSON.parse((calls(spy)[call][1] as RequestInit).body as string);

beforeEach(() => {
  push.mockReset();
  setCsrfToken("tok");
});

function renderPage() {
  return render(
    <MeContext.Provider value={me}>
      <NewMeetingPage />
    </MeContext.Provider>,
  );
}

test("loads the team directory and defaults the start time to now in Jakarta", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T17:30:00Z"));
  const spy = chain([jsonResponse(directory)]);
  renderPage();
  expect(await screen.findByRole("checkbox", { name: /Dimas Pratama/ })).toBeInTheDocument();
  expect(calls(spy)[0][0]).toBe("/api/users");
  expect(screen.getByLabelText(/Waktu mulai/)).toHaveValue("2026-12-15T00:30");
  vi.useRealTimers();
});

test("creating a meeting posts the trimmed title, Jakarta-offset time and chosen participants, then opens it", async () => {
  const spy = chain([jsonResponse(directory), jsonResponse(created, 201)]);
  renderPage();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("checkbox", { name: /Dimas Pratama/ }));
  await user.type(screen.getByLabelText("Judul rapat"), "  Rapat produk  ");
  await user.clear(screen.getByLabelText(/Waktu mulai/));
  await user.type(screen.getByLabelText(/Waktu mulai/), "2026-12-14T10:00");
  await user.click(screen.getByRole("button", { name: "Buat rapat" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/meetings/9"));
  expect(calls(spy)[1][0]).toBe("/api/meetings");
  expect(bodyOf(spy, 1)).toEqual({ title: "Rapat produk", started_at: "2026-12-14T10:00:00+07:00", participant_ids: [1, 2] });
});

test("a blank title is not submitted", async () => {
  const spy = chain([jsonResponse(directory)]);
  renderPage();
  await screen.findByRole("checkbox", { name: /Dimas Pratama/ });
  await userEvent.setup().type(screen.getByLabelText("Judul rapat"), "   ");
  await userEvent.setup().click(screen.getByRole("button", { name: "Buat rapat" }));
  expect(calls(spy)).toHaveLength(1);
  expect(await screen.findByText(/judul rapat wajib diisi/i)).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

test("a server rejection is shown and the form stays usable", async () => {
  chain([jsonResponse(directory), jsonResponse({ detail: "Ada peserta yang tidak ditemukan atau sudah nonaktif." }, 422)]);
  renderPage();
  await userEvent.setup().type(await screen.findByLabelText("Judul rapat"), "Rapat");
  await userEvent.setup().click(screen.getByRole("button", { name: "Buat rapat" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("tidak ditemukan atau sudah nonaktif");
  expect(screen.getByRole("button", { name: "Buat rapat" })).toBeEnabled();
  expect(push).not.toHaveBeenCalled();
});

test("the button is busy while the meeting is being created", async () => {
  let release!: (r: Response) => void;
  chain([jsonResponse(directory), new Promise<Response>((res) => (release = res))]);
  renderPage();
  await userEvent.setup().type(await screen.findByLabelText("Judul rapat"), "Rapat");
  await userEvent.setup().click(screen.getByRole("button", { name: "Buat rapat" }));
  expect(screen.getByRole("button", { name: "Buat rapat" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Buat rapat" })).toHaveAttribute("aria-busy", "true");
  release(jsonResponse(created, 201));
  await waitFor(() => expect(push).toHaveBeenCalled());
});

test("if the directory cannot be loaded the creator can still make a private meeting", async () => {
  chain([jsonResponse({ detail: "x" }, 500)]);
  renderPage();
  expect(await screen.findByText(/daftar anggota tidak bisa dimuat/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Buat rapat" })).toBeEnabled();
});


// --- catatan privasi: ke mana data rapat pergi ----------------------------------------------------------

describe("privacy note", () => {
  const note = () => screen.findByRole("note", { name: "Privasi" });

  test("says audio stays on this server and the transcript text stays on the local network", async () => {
    chain([jsonResponse(directory)]);
    renderPage();
    const n = await note();
    expect(n).toHaveTextContent("Audio diproses di server ini dan tidak dikirim keluar.");
    expect(n).toHaveTextContent(/Hanya teks transkrip yang dikirim ke model AI/);
    expect(n).toHaveTextContent(/jaringan lokal/i);
    expect(n).not.toHaveTextContent(/di luar jaringan lokal/i);
  });

  test("warns plainly when the model is outside the local network", async () => {
    chain([jsonResponse(directory)], () => jsonResponse({ llm_is_local: false }));
    renderPage();
    const n = await note();
    expect(n).toHaveTextContent("Audio diproses di server ini dan tidak dikirim keluar.");
    expect(n).toHaveTextContent(/teks transkrip dikirim ke model AI di luar jaringan lokal/i);
  });

  test("never shows the model's address", async () => {
    chain([jsonResponse(directory)], () => jsonResponse({ llm_is_local: true, base_url: "http://192.168.1.20:8080/v1" }));
    renderPage();
    expect((await note()).textContent).not.toMatch(/192\.168|http/);
  });

  test("explains who sees the recap", async () => {
    chain([jsonResponse(directory)]);
    renderPage();
    expect(await note()).toHaveTextContent(/Peserta menentukan siapa yang boleh melihat rekap/);
  });

  test("when the status cannot be read it claims nothing instead of guessing, and the form still works", async () => {
    chain([jsonResponse(directory)], () => jsonResponse({ detail: "x" }, 500));
    renderPage();
    expect(await screen.findByLabelText("Judul rapat")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("note", { name: "Privasi" })).not.toBeInTheDocument());
    expect(screen.queryByText(/tidak dikirim keluar/)).not.toBeInTheDocument();
  });
});
