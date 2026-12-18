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
const OTHER_PARTICIPANT = me({ id: 2, name: "Dimas Pratama" });

const meeting = (over = {}) => ({
  id: 3,
  title: "Sinkron Mingguan Dukungan",
  started_at: "2026-12-14T07:00:00Z",
  duration_s: null,
  status: "uploading",
  created_by: 1,
  audio_deleted_at: null,
  has_audio: false,
  participants: [
    { id: 1, name: "Rani Wulandari" },
    { id: 2, name: "Dimas Pratama" },
  ],
  ...over,
});
const detail = () => ({ meeting: meeting(), segments: [], clusters: [], summary: null, action_items: [] });

const EMPTY = { chunks: 0, bytes: 0, next_chunk: 0, missing: [], last_received_at: null, idle_s: null, stored_seconds: null };
// idle_s dihitung server dari jamnya sendiri; jam peramban tak dipakai (bisa selisih).
const stored = (over = {}) => ({ chunks: 188, bytes: 9_400_000, next_chunk: 188, missing: [], last_received_at: "2026-12-16T07:00:00Z", idle_s: 720, stored_seconds: 1880, ...over });

type Handler = (body: unknown) => Response | Promise<Response>;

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

const base = (recording: object): Record<string, Handler> => ({
  "GET /api/meetings/3": () => jsonResponse(detail()),
  "GET /api/meetings/3/recording": () => jsonResponse(recording),
});

function show(who: Me | null = CREATOR) {
  return render(
    <MeContext.Provider value={who}>
      <MeetingPage />
    </MeContext.Provider>,
  );
}

const panel = () => screen.findByRole("region", { name: /terputus/ });

beforeEach(() => {
  setCsrfToken("t");
  nav.push.mockClear();
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
  vi.stubGlobal("MediaRecorder", class {});
});
afterEach(() => vi.unstubAllGlobals());

test("a new meeting with nothing stored shows the normal audio source, not the recovery panel", async () => {
  const calls = api(base(EMPTY));
  show();
  expect(await screen.findByRole("checkbox", { name: /sudah diberi tahu/i })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /terputus/ })).not.toBeInTheDocument();
  expect(calls.some((c) => c.key === "GET /api/meetings/3/recording")).toBe(true);
});

test("stored chunks mean an interrupted recording: the panel says how much is safe and when it stopped, and no recorder is offered that could overwrite it", async () => {
  api(base(stored()));
  show();
  const region = await panel();
  expect(within(region).getByRole("heading", { name: /terputus 12 menit lalu/ })).toBeInTheDocument();
  expect(region).toHaveTextContent("31:20 pertama sudah tersimpan di server");
  for (const name of ["Lanjut merekam", "Proses yang sudah ada", "Buang"]) expect(within(region).getByRole("button", { name })).toBeEnabled();
  expect(screen.queryByRole("checkbox", { name: /sudah diberi tahu/i })).not.toBeInTheDocument();
});

test.each([null, 0.5])("when the stored length is unknown or under a second the panel does not print 00:00 (%s)", async (seconds) => {
  api(base(stored({ stored_seconds: seconds })));
  show();
  const region = await panel();
  expect(region).toHaveTextContent("Bagian pertama rekaman sudah tersimpan di server");
  expect(region).not.toHaveTextContent("00:00");
});

test("continuing opens the recorder; a new take is consented to again", async () => {
  api(base(stored()));
  show();
  const user = userEvent.setup();
  await user.click(within(await panel()).getByRole("button", { name: "Lanjut merekam" }));
  expect(await screen.findByRole("checkbox", { name: /sudah diberi tahu/i })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /terputus/ })).not.toBeInTheDocument();
});

test("processing what is already there finishes the recording and reloads the meeting", async () => {
  const calls = api({ ...base(stored()), "POST /api/meetings/3/finish": () => jsonResponse({ meeting_id: 3, job_id: 7, status: "queued" }, 202) });
  show();
  const user = userEvent.setup();
  await user.click(within(await panel()).getByRole("button", { name: "Proses yang sudah ada" }));
  await waitFor(() => expect(calls.filter((c) => c.key === "GET /api/meetings/3")).toHaveLength(2));
  expect(calls.some((c) => c.key === "POST /api/meetings/3/finish")).toBe(true);
});

test("a refusal from the server stays in the panel", async () => {
  api({ ...base(stored()), "POST /api/meetings/3/finish": () => jsonResponse({ detail: "Rekaman terlalu pendek." }, 422) });
  show();
  const user = userEvent.setup();
  const region = await panel();
  await user.click(within(region).getByRole("button", { name: "Proses yang sudah ada" }));
  expect(await within(region).findByRole("alert")).toHaveTextContent("terlalu pendek");
});

test("missing chunks are named and only discarding remains possible", async () => {
  api(base(stored({ missing: [3, 4] })));
  show();
  const region = await panel();
  expect(region).toHaveTextContent(/potongan nomor 3, 4/i);
  expect(within(region).getByRole("button", { name: "Lanjut merekam" })).toBeDisabled();
  expect(within(region).getByRole("button", { name: "Proses yang sudah ada" })).toBeDisabled();
  expect(within(region).getByRole("button", { name: "Buang" })).toBeEnabled();
});

test("discarding asks once and deletes the interrupted meeting without typing its title", async () => {
  const calls = api({ ...base(stored()), "DELETE /api/meetings/3": () => jsonResponse(null, 204) });
  show();
  const user = userEvent.setup();
  await user.click(within(await panel()).getByRole("button", { name: "Buang" }));
  const dialog = await screen.findByRole("dialog", { name: "Buang rapat ini?" });
  await user.click(within(dialog).getByRole("button", { name: "Buang rapat" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/meetings"));
  expect(calls.find((c) => c.key === "DELETE /api/meetings/3")?.body).toEqual({});
});

test("the live-recording guard follows the server's idle time even when the browser clock is wrong by hours", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T00:00:00Z")); // jam peramban 4 hari lebih maju dari server
  try {
    api(base(stored({ idle_s: 5 })));
    show();
    expect(await screen.findByText(/masih menerima potongan/)).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("a participant who is not the creator sees only a note: no recorder, no actions (they could overwrite or end the creator's recording)", async () => {
  // Temuan review S11.1 (kritis): server kini menolak peserta lain (403); antarmukanya tak menawarkan apa pun.
  api(base(stored()));
  show(OTHER_PARTICIPANT);
  expect(await screen.findByText(/Hanya pembuat rapat atau admin yang bisa menambahkan audio/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /terputus/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Lanjut merekam|Proses yang sudah ada|Buang/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: /sudah diberi tahu/i })).not.toBeInTheDocument();
});

test("chunks that are still arriving mean the recording is live somewhere else: no actions until it stops, and checking again can show the panel", async () => {
  const recent = stored({ idle_s: 5 });
  let answer: object = recent;
  const calls = api({ ...base(recent), "GET /api/meetings/3/recording": () => jsonResponse(answer) });
  show();
  expect(await screen.findByText(/masih menerima potongan/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Lanjut merekam|Proses yang sudah ada|Buang/ })).not.toBeInTheDocument();
  answer = stored(); // 12 menit lalu
  await userEvent.setup().click(screen.getByRole("button", { name: "Periksa lagi" }));
  expect(await panel()).toBeInTheDocument();
  expect(calls.filter((c) => c.key === "GET /api/meetings/3/recording")).toHaveLength(2);
});

test("if the stored state cannot be read nothing is offered that could overwrite it", async () => {
  api({ "GET /api/meetings/3": () => jsonResponse(detail()), "GET /api/meetings/3/recording": () => jsonResponse({ detail: "Terjadi kesalahan." }, 500) });
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent(/rekaman yang tersimpan/i);
  expect(screen.queryByRole("checkbox", { name: /sudah diberi tahu/i })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Coba lagi" })).toBeInTheDocument();
});
