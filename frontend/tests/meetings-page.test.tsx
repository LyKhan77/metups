import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, vi } from "vitest";
import MeetingsPage from "@/app/(app)/meetings/page";
import type { DirectoryUser } from "@/components/ParticipantPicker";
import { setCsrfToken } from "@/lib/api";
import type { JobStatus } from "@/lib/useJobStatus";
import type { MeetingListItem } from "@/lib/types";
import { jsonResponse } from "./helpers";

const item = (over: Partial<MeetingListItem> = {}): MeetingListItem => ({
  id: 3,
  title: "Review Desain Onboarding",
  started_at: "2026-12-14T07:00:00Z", // Sen, 14 Des 14:00 WIB
  duration_s: 2880,
  status: "done",
  created_by: 1,
  audio_deleted_at: null,
  has_audio: true,
  participants: [
    { id: 1, name: "Rani Wulandari" },
    { id: 2, name: "Dimas Pratama" },
  ],
  recap: "Alur daftar dipangkas jadi tiga langkah.",
  decision_count: 2,
  task_count: 3,
  unnamed_speakers: 0,
  ...over,
});

const USERS: DirectoryUser[] = [
  { id: 1, name: "Rani Wulandari", has_voice: true },
  { id: 2, name: "Dimas Pratama", has_voice: false },
];

type Mock = { params: () => URLSearchParams[]; last: () => URLSearchParams };

/** Palsukan backend: daftar rapat (dengan X-Total-Count), direktori, dan status job. */
function mockApi(
  opts: {
    items?: MeetingListItem[] | ((p: URLSearchParams) => MeetingListItem[]);
    total?: number | ((p: URLSearchParams) => number);
    jobs?: Record<number, JobStatus>;
    fail?: () => boolean;
  } = {},
): Mock {
  const seen: URLSearchParams[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input), "http://x");
    if (url.pathname === "/api/meetings") {
      seen.push(url.searchParams);
      if (opts.fail?.()) return jsonResponse({ detail: "Terjadi kesalahan pada server (500)." }, 500);
      const items = typeof opts.items === "function" ? opts.items(url.searchParams) : (opts.items ?? [item()]);
      const total = typeof opts.total === "function" ? opts.total(url.searchParams) : (opts.total ?? items.length);
      return new Response(JSON.stringify(items), { headers: { "content-type": "application/json", "X-Total-Count": String(total) } });
    }
    if (url.pathname === "/api/users") return jsonResponse(USERS);
    const job = /^\/api\/meetings\/(\d+)\/status$/.exec(url.pathname);
    if (job) return jsonResponse(opts.jobs?.[Number(job[1])] ?? { state: "none", stage: null, progress: 0, error: null });
    throw new Error(`fetch tak terduga: ${url}`);
  });
  return { params: () => seen, last: () => seen[seen.length - 1] };
}

const open = (search = "") => window.history.pushState({}, "", `/meetings${search}`);
const table = () => screen.getByRole("table", { name: "Daftar rapat" });
const headerText = (h: HTMLElement) => h.textContent?.replace(/[↑↓]/g, "").trim(); // panah urutan hanya hiasan
const rows = () => within(table()).getAllByRole("row").slice(1); // tanpa baris judul kolom
const many = (n: number, from = 1) => Array.from({ length: n }, (_, i) => item({ id: from + i, title: `Rapat ${from + i}` }));

beforeEach(() => {
  setCsrfToken("tok");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T03:00:00Z")); // Rab, 16 Des, 10:00 WIB
});
afterEach(() => vi.useRealTimers());

// --- tampilan dasar ---------------------------------------------------------------------------

describe("daftar", () => {
  test("shows each meeting as a row with title link, date, duration, task count and status", async () => {
    mockApi({ items: [item()], total: 48 });
    open();
    render(<MeetingsPage />);
    const row = (await screen.findByRole("link", { name: "Review Desain Onboarding" })).closest("tr")!;
    expect(screen.getByRole("link", { name: "Review Desain Onboarding" })).toHaveAttribute("href", "/meetings/3");
    expect(row).toHaveTextContent("Alur daftar dipangkas jadi tiga langkah.");
    expect(row).toHaveTextContent("Sen, 14 Des · 14:00");
    expect(row).toHaveTextContent("48 mnt");
    expect(within(row).getByLabelText("Rani Wulandari")).toBeInTheDocument();
    expect(within(row).getByText("Selesai")).toBeInTheDocument();
    expect(within(row).getByRole("cell", { name: "3" })).toBeInTheDocument();
  });

  test("the header says how many meetings there are and the page range is announced", async () => {
    mockApi({ items: many(20), total: 48 });
    open();
    render(<MeetingsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Rapat" })).toBeInTheDocument();
    expect(await screen.findByText("48 rapat")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Menampilkan 1–20 dari 48 rapat");
  });

  test("a meeting without a recap or duration still reads sensibly", async () => {
    mockApi({ items: [item({ recap: null, duration_s: null, task_count: 0, status: "failed" })] });
    open();
    render(<MeetingsPage />);
    const [row] = await waitFor(() => {
      const r = rows();
      expect(r.length).toBe(1);
      return r;
    });
    expect(within(row).getByText("Gagal")).toBeInTheDocument();
    expect(row).not.toHaveTextContent("null");
    expect(within(row).getAllByText("–").length).toBeGreaterThanOrEqual(1);
  });

  test("a done meeting with unnamed speakers says so", async () => {
    mockApi({ items: [item({ unnamed_speakers: 1 })] });
    open();
    render(<MeetingsPage />);
    expect(await screen.findByText("1 belum dikenali")).toBeInTheDocument();
  });

  test("a processing meeting shows live progress from its job", async () => {
    mockApi({ items: [item({ id: 5, status: "processing", recap: null })], jobs: { 5: { state: "running", stage: "diarize", progress: 0.62, error: null } } });
    open();
    render(<MeetingsPage />);
    expect(await screen.findByText(/Memisahkan pembicara/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progres pemrosesan" })).toHaveAttribute("aria-valuenow", "62");
  });

  test("shows a loading note first and a retry button when the list cannot be loaded", async () => {
    let failing = true;
    const api = mockApi({ fail: () => failing });
    open();
    render(<MeetingsPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Memuat rapat…");
    expect(await screen.findByRole("alert")).toHaveTextContent("Tidak bisa memuat rapat");
    failing = false;
    await userEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
    expect(api.params()).toHaveLength(2);
  });

  test("an empty list invites to create a meeting; an empty result under filters offers to clear them", async () => {
    mockApi({ items: [], total: 0 });
    open();
    const { unmount } = render(<MeetingsPage />);
    expect(await screen.findByText("Belum ada rapat.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buat rapat" })).toHaveAttribute("href", "/meetings/new");
    unmount();

    vi.restoreAllMocks();
    mockApi({ items: [], total: 0 });
    open("?q=tidak-ada&mine=1");
    render(<MeetingsPage />);
    expect(await screen.findByText("Tidak ada rapat yang cocok.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hapus saringan" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.getByRole("searchbox", { name: "Cari rapat" })).toHaveValue("");
  });
});

// --- URL sebagai sumber keadaan ---------------------------------------------------------------

describe("saringan di URL", () => {
  test("applies the filters in the URL to the request and to the controls", async () => {
    const api = mockApi({ total: 48 });
    open("?q=dana&status=done&mine=1&sort=title&order=asc&page=2");
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const p = api.last();
    expect([p.get("q"), p.getAll("status"), p.get("mine"), p.get("sort"), p.get("order"), p.get("limit"), p.get("offset")]).toEqual(["dana", ["done"], "true", "title", "asc", "20", "20"]);
    expect(screen.getByRole("searchbox", { name: "Cari rapat" })).toHaveValue("dana");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("done");
    expect(screen.getByRole("button", { name: "Milikku" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("columnheader", { name: /Judul/ })).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("status")).toHaveTextContent("Menampilkan 21–21 dari 48 rapat");
  });

  test("typing in the search box waits a moment, updates the URL, resets to page 1 and searches", async () => {
    const api = mockApi({ total: 48 });
    open("?page=3");
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const before = api.params().length;
    await userEvent.type(screen.getByRole("searchbox", { name: "Cari rapat" }), "anggaran");
    expect(api.params()).toHaveLength(before); // belum ada permintaan per ketikan
    await waitFor(() => expect(api.last().get("q")).toBe("anggaran"));
    expect(api.last().get("offset")).toBe("0");
    expect(window.location.search).toBe("?q=anggaran");
    expect(api.params().length - before).toBe(1);
  });

  test("the status select maps to API statuses and back", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "processing");
    await waitFor(() => expect(api.last().getAll("status")).toEqual(["queued", "processing"]));
    expect(window.location.search).toBe("?status=queued&status=processing");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "");
    await waitFor(() => expect(api.last().getAll("status")).toEqual([]));
    expect(window.location.search).toBe("");
  });

  test("date presets turn into inclusive ranges ending today (Jakarta)", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Tanggal" }), "30d");
    await waitFor(() => expect(api.last().get("from")).toBe("2026-11-17"));
    expect(api.last().get("to")).toBe("2026-12-16");
    expect(window.location.search).toBe("?from=2026-11-17&to=2026-12-16");
    expect(screen.getByRole("combobox", { name: "Tanggal" })).toHaveValue("30d");
  });

  test("a range from elsewhere (e.g. the week strip) is shown as a custom range", async () => {
    mockApi();
    open("?from=2026-12-14&to=2026-12-20");
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const select = screen.getByRole("combobox", { name: "Tanggal" });
    expect(select).toHaveValue("custom");
    expect(within(select).getByRole("option", { name: "14 Des – 20 Des" })).toBeInTheDocument();
  });

  test("the participant select lists the directory and filters by person", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const select = await screen.findByRole("combobox", { name: "Peserta" });
    await waitFor(() => expect(within(select).getByRole("option", { name: "Dimas Pratama" })).toBeInTheDocument());
    await userEvent.selectOptions(select, "2");
    await waitFor(() => expect(api.last().get("participant_id")).toBe("2"));
    expect(window.location.search).toBe("?participant=2");
  });

  test("Milikku and Perlu dicek are toggles", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const mine = screen.getByRole("button", { name: "Milikku" });
    const review = screen.getByRole("button", { name: "Perlu dicek" });
    expect([mine, review].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
    await userEvent.click(mine);
    await userEvent.click(review);
    await waitFor(() => expect([api.last().get("mine"), api.last().get("review")]).toEqual(["true", "true"]));
    expect(window.location.search).toBe("?mine=1&review=1");
    await userEvent.click(mine);
    await waitFor(() => expect(api.last().get("mine")).toBeNull());
    expect(mine).toHaveAttribute("aria-pressed", "false");
  });

  test("the browser back button restores the previous filters", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    await userEvent.click(screen.getByRole("button", { name: "Milikku" }));
    await waitFor(() => expect(api.last().get("mine")).toBe("true"));
    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(api.last().get("mine")).toBeNull());
    expect(screen.getByRole("button", { name: "Milikku" })).toHaveAttribute("aria-pressed", "false");
  });

  test("an answer that arrives after a newer request is ignored", async () => {
    const resolvers: ((r: Response) => void)[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "http://x");
      if (url.pathname === "/api/users") return Promise.resolve(jsonResponse(USERS));
      return new Promise<Response>((resolve) => resolvers.push(resolve));
    });
    open();
    render(<MeetingsPage />);
    await waitFor(() => expect(resolvers).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "Milikku" }));
    await waitFor(() => expect(resolvers).toHaveLength(2));
    const reply = (items: MeetingListItem[]) => new Response(JSON.stringify(items), { headers: { "content-type": "application/json", "X-Total-Count": String(items.length) } });
    resolvers[1](reply([item({ id: 9, title: "Hasil terbaru" })]));
    expect(await screen.findByRole("link", { name: "Hasil terbaru" })).toBeInTheDocument();
    resolvers[0](reply([item({ id: 8, title: "Hasil basi" })]));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link", { name: "Hasil basi" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hasil terbaru" })).toBeInTheDocument();
  });
});

// --- urutan dan halaman -----------------------------------------------------------------------

describe("urut dan halaman", () => {
  test("clicking a column header sorts by it (its natural direction first), clicking again flips", async () => {
    const api = mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const header = (name: RegExp) => screen.getByRole("columnheader", { name });
    expect(header(/Tanggal/)).toHaveAttribute("aria-sort", "descending");
    expect(header(/Judul/)).toHaveAttribute("aria-sort", "none");

    await userEvent.click(within(header(/Judul/)).getByRole("button"));
    await waitFor(() => expect([api.last().get("sort"), api.last().get("order")]).toEqual(["title", "asc"]));
    expect(header(/Judul/)).toHaveAttribute("aria-sort", "ascending");
    expect(header(/Tanggal/)).toHaveAttribute("aria-sort", "none");

    await userEvent.click(within(header(/Judul/)).getByRole("button"));
    await waitFor(() => expect(api.last().get("order")).toBeNull()); // desc = bawaan
    expect(header(/Judul/)).toHaveAttribute("aria-sort", "descending");
    expect(window.location.search).toBe("?sort=title");
  });

  test("only the sortable columns have sort buttons", async () => {
    mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const sortable = screen.getAllByRole("columnheader").filter((h) => within(h).queryByRole("button"));
    expect(sortable.map(headerText)).toEqual(["Judul", "Tanggal", "Durasi", "Status"]);
  });

  test("pagination moves by page, updates the range text and disables the ends", async () => {
    const api = mockApi({ items: (p) => many(p.get("offset") === "40" ? 8 : 20, Number(p.get("offset")) + 1), total: 48 });
    open();
    render(<MeetingsPage />);
    const nav = await screen.findByRole("navigation", { name: "Halaman rapat" });
    expect(within(nav).getByRole("button", { name: "Sebelumnya" })).toBeDisabled();
    expect(within(nav).getByText("1–20 dari 48")).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole("button", { name: "Berikutnya" }));
    await waitFor(() => expect(api.last().get("offset")).toBe("20"));
    expect(window.location.search).toBe("?page=2");
    expect(await within(nav).findByText("21–40 dari 48")).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole("button", { name: "Berikutnya" }));
    expect(await within(nav).findByText("41–48 dari 48")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Berikutnya" })).toBeDisabled();
    expect(within(nav).getByRole("button", { name: "Sebelumnya" })).toBeEnabled();
  });

  test("a page past the end (stale link) falls back to the last page", async () => {
    const api = mockApi({ items: (p) => (p.get("offset") === "0" ? many(5) : []), total: 5 });
    open("?page=9");
    render(<MeetingsPage />);
    await waitFor(() => expect(api.last().get("offset")).toBe("0"));
    expect(await screen.findByRole("link", { name: "Rapat 1" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  test("no pagination when everything fits on one page", async () => {
    mockApi({ items: many(3), total: 3 });
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Rapat 1" });
    expect(screen.queryByRole("navigation", { name: "Halaman rapat" })).not.toBeInTheDocument();
  });
});

// --- aksesibilitas ----------------------------------------------------------------------------

describe("aksesibilitas", () => {
  test("is a real table with a caption, column headers and one link per row for the title", async () => {
    mockApi({ items: many(3) });
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Rapat 1" });
    const headers = within(table()).getAllByRole("columnheader");
    expect(within(headers[0]).getByRole("checkbox", { name: "Pilih semua rapat di halaman ini" })).toBeInTheDocument(); // kolom pilih (S14.8)
    expect(headers.slice(1).map(headerText)).toEqual(["Judul", "Tanggal", "Durasi", "Peserta", "Tugas", "Status"]);
    expect(rows()).toHaveLength(3);
    for (const row of rows()) expect(within(row).getAllByRole("link")).toHaveLength(1);
  });

  test("every control has an accessible name", async () => {
    mockApi();
    open();
    render(<MeetingsPage />);
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    const controls = [
      ["searchbox", "Cari rapat"],
      ["combobox", "Status"],
      ["combobox", "Tanggal"],
      ["button", "Milikku"],
      ["button", "Perlu dicek"],
    ] as const;
    for (const [role, name] of controls) expect(screen.getByRole(role, { name })).toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Peserta" })).toBeInTheDocument();
  });
});

// jsdom tak menghitung tata letak; aturan CSS yang mencegah luapan ke samping pada layar sempit dijaga lewat teks CSS-nya
// (kedua pelanggar ditemukan saat tinjau visual 390 px: tanggal yang tak bisa membungkus menabrak avatar, tombol halaman menyembul 3 px).
describe("layar sempit", () => {
  test("the date can wrap inside the card layout and pagination wraps instead of overflowing", async () => {
    const { cssOf } = await import("./helpers");
    const table = cssOf("MeetingsTable");
    const narrow = table.slice(table.indexOf("@media (max-width: 720px)"));
    expect(narrow).toMatch(/\.date\s*\{[^}]*white-space:\s*normal/);
    expect(cssOf("Pagination")).toMatch(/\.nav\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  // Ditemukan e2e di 390 px: kolom pilih (S14.8) menggeser semua `td:nth-child(n)` sehingga sel judul memakai aturan tanggal dan menyusut ke lebar nol.
  test("the phone card places each cell by its own class, never by position, so a leading column cannot shift them", async () => {
    const { cssOf } = await import("./helpers");
    const table = cssOf("MeetingsTable");
    const narrow = table.slice(table.indexOf("@media (max-width: 720px)"));
    expect(narrow).not.toMatch(/nth-child/);
    for (const cell of ["titleCell", "cDate", "cDuration", "cPeople", "cTasks", "cStatus", "pick"]) expect(narrow).toContain(`.${cell}`);
  });
});
