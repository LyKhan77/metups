import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import Home from "@/components/Home";
import BerandaPage from "@/app/(app)/page";
import { formatMeetingMeta } from "@/lib/dates";
import { MeContext } from "@/lib/me";
import type { MeetingListItem } from "@/lib/types";
import { setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

const meeting = (over: Partial<MeetingListItem> = {}): MeetingListItem => ({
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
  recap: "Alur daftar dipangkas jadi tiga langkah.",
  decision_count: 2,
  task_count: 3,
  unnamed_speakers: 0,
  ...over,
});

const TASKS = "/api/action-items?owner=me&status=open";
const TODAY = "2026-12-16";

type TaskRow = { id: number; meeting_id: number; meeting_title: string; text: string; owner_user_id: number | null; owner_label: string | null; due_date: string | null; done: boolean };
type Call = { url: string; method: string; body: unknown };

/** Palsukan backend untuk Beranda: umpan, hitungan minggu, hitungan "perlu dicek", tugas, dan PATCH tugas. */
function serve(
  opts: {
    tasks?: TaskRow[];
    patch?: (id: number) => Response;
    feed?: (p: URLSearchParams) => MeetingListItem[] | Response;
    week?: MeetingListItem[];
    review?: number;
    weekFails?: boolean;
    reviewFails?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (url === TASKS) return jsonResponse(opts.tasks ?? []);
    if (url.startsWith("/api/meetings?")) {
      const p = new URL(url, "http://x").searchParams;
      if (p.has("from")) return opts.weekFails ? jsonResponse({ detail: "x" }, 500) : jsonResponse(opts.week ?? []);
      if (p.get("review") === "true" && p.get("limit") === "1") {
        if (opts.reviewFails) return jsonResponse({ detail: "x" }, 500);
        return new Response("[]", { headers: { "content-type": "application/json", "X-Total-Count": String(opts.review ?? 0) } });
      }
      const feed = opts.feed ? opts.feed(p) : [meeting()];
      return feed instanceof Response ? feed : jsonResponse(feed);
    }
    const m = url.match(/^\/api\/action-items\/(\d+)$/);
    if (m && method === "PATCH") return (opts.patch ?? (() => jsonResponse({ ok: true })))(Number(m[1]));
    throw new Error(`fetch tak terduga: ${method} ${url}`);
  });
  return calls;
}

beforeEach(() => {
  setCsrfToken("tok");
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-16T03:00:00Z")); // Rab, 16 Des, 10:00 WIB
});
afterEach(() => vi.useRealTimers());

const me = { id: 1, email: "rani@example.test", name: "Rani Wulandari", role: "admin" as const, locale: "id" as const, csrf_token: "t" };
const renderPage = () =>
  render(
    <MeContext.Provider value={me}>
      <BerandaPage />
    </MeContext.Provider>,
  );
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

// --- formatMeetingMeta ------------------------------------------------------------

test("formatMeetingMeta uses Jakarta time", () => {
  expect(formatMeetingMeta("2026-12-14T02:30:00Z", 4320)).toBe("Sen, 14 Des · 09:30 · 1 j 12 mnt");
});

test("formatMeetingMeta: late-night UTC meeting shows next local day", () => {
  expect(formatMeetingMeta("2026-12-14T17:30:00Z", 600)).toMatch(/^Sel, 15 Des · 00:30/);
});

test.each([
  [30, "< 1 mnt"],
  [60, "1 mnt"],
  [2880, "48 mnt"],
  [3600, "1 j"],
  [3900, "1 j 05 mnt"],
  [4320, "1 j 12 mnt"],
  [7200, "2 j"],
])("formatMeetingMeta writes a %i second duration as %s", (seconds, expected) => {
  expect(formatMeetingMeta("2026-12-14T02:30:00Z", seconds)).toBe(`Sen, 14 Des · 09:30 · ${expected}`);
});

test("formatMeetingMeta leaves the duration out while it is unknown", () => {
  expect(formatMeetingMeta("2026-12-14T02:30:00Z", null)).toBe("Sen, 14 Des · 09:30");
});

test("formatMeetingMeta names every weekday and month in Indonesian", () => {
  expect(formatMeetingMeta("2026-12-13T05:00:00Z", null)).toMatch(/^Min, 13 Des/);
  expect(formatMeetingMeta("2026-05-20T05:00:00Z", null)).toMatch(/^Rab, 20 Mei/);
  expect(formatMeetingMeta("2026-08-01T05:00:00Z", null)).toMatch(/^Sab, 1 Agu/);
});

// --- Home: tampilan -----------------------------------------------------------------

const homeProps = { today: TODAY, weekCounts: {}, reviewCount: null, filter: "all" as const, onFilter: () => {} };

describe("Home", () => {
  beforeEach(() => serve());

  test("greets by first name under the date", () => {
    render(<Home name="Rani Wulandari" meetings={[]} {...homeProps} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Halo, Rani.");
    expect(screen.getByText("Rabu, 16 Des")).toBeInTheDocument();
  });

  test("empty state teaches the next action", () => {
    render(<Home name="Rani Wulandari" meetings={[]} {...homeProps} />);
    expect(screen.getByText(/rekam rapat pertamamu/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buat rapat" })).toHaveAttribute("href", "/meetings/new");
  });

  test("an empty result under a filter says so instead of inviting to create", () => {
    render(<Home name="Rani" meetings={[]} {...homeProps} filter="review" />);
    expect(screen.getByText("Tidak ada rapat untuk saringan ini.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Buat rapat" })).not.toBeInTheDocument();
  });

  test("meetings are grouped under day headings, newest first, with a way to the full list", () => {
    render(
      <Home
        name="Rani"
        {...homeProps}
        meetings={[meeting({ id: 1, title: "Pertama", started_at: "2026-12-16T01:00:00Z" }), meeting({ id: 2, title: "Kedua", started_at: "2026-12-15T05:00:00Z" })]}
      />,
    );
    const feed = within(screen.getByRole("region", { name: "Aktivitas rapat" }));
    expect(feed.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Hari iniRabu, 16 Des", "KemarinSelasa, 15 Des"]);
    expect(screen.getByRole("link", { name: "Lihat semua rapat →" })).toHaveAttribute("href", "/meetings");
  });

  test("the filter offers Semua, Milikku and Perlu dicek with its count, and reports a change", async () => {
    const onFilter = vi.fn();
    render(<Home name="Rani" meetings={[meeting()]} {...homeProps} reviewCount={2} onFilter={onFilter} />);
    const group = screen.getByRole("radiogroup", { name: "Saring rapat" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Semua", "Milikku", "Perlu dicek · 2"]);
    expect(within(group).getByRole("radio", { name: "Semua" })).toBeChecked();
    await user().click(within(group).getByRole("radio", { name: "Milikku" }));
    expect(onFilter).toHaveBeenCalledWith("mine");
  });

  test("without a review count the chip carries no number", () => {
    render(<Home name="Rani" meetings={[meeting()]} {...homeProps} reviewCount={null} />);
    expect(screen.getByRole("radio", { name: "Perlu dicek" })).toBeInTheDocument();
  });

});

// --- halaman: memuat, galat, ulang, saringan ------------------------------------------

describe("Beranda page", () => {
  test("shows a loading status, then the feed, and asks for the feed, the week and the review count", async () => {
    const calls = serve({ review: 2 });
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Memuat rapat");
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("radio", { name: "Perlu dicek · 2" })).toBeInTheDocument());
    const urls = calls.map((c) => c.url);
    expect(urls).toContain("/api/meetings?limit=30");
    expect(urls).toContain("/api/meetings?from=2026-12-14&to=2026-12-20&limit=200");
    expect(urls).toContain("/api/meetings?review=true&limit=1");
  });

  test("week counts come from the week request", async () => {
    serve({ week: [meeting({ id: 1, started_at: "2026-12-14T02:00:00Z" }), meeting({ id: 2, started_at: "2026-12-14T09:00:00Z" })] });
    renderPage();
    expect(await screen.findByRole("link", { name: "Senin, 14 Des, 2 rapat" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rabu, 16 Des, hari ini, tidak ada rapat" })).toBeInTheDocument();
  });

  test("a week or review request that fails does not hide the feed", async () => {
    serve({ weekFails: true, reviewFails: true });
    renderPage();
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Selasa, 15 Des, tidak ada rapat" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Perlu dicek" })).toBeInTheDocument();
  });

  test("shows the empty state when there are no meetings", async () => {
    serve({ feed: () => [] });
    renderPage();
    expect(await screen.findByText(/rekam rapat pertamamu/i)).toBeInTheDocument();
  });

  test("an error is recoverable", async () => {
    let n = 0;
    serve({ feed: () => (++n === 1 ? jsonResponse({ detail: "x" }, 500) : [meeting()]) });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Tidak bisa memuat rapat");
    await user().click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
  });

  test("choosing Milikku or Perlu dicek asks the feed again with that filter, and Semua goes back", async () => {
    const calls = serve({ feed: (p) => (p.get("mine") ? [meeting({ id: 7, title: "Punyaku" })] : p.get("review") ? [meeting({ id: 8, title: "Perlu dicek saja" })] : [meeting()]) });
    renderPage();
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    await user().click(screen.getByRole("radio", { name: "Milikku" }));
    expect(await screen.findByRole("link", { name: "Punyaku" })).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain("/api/meetings?limit=30&mine=true");
    await user().click(screen.getByRole("radio", { name: /^Perlu dicek/ }));
    expect(await screen.findByRole("link", { name: "Perlu dicek saja" })).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain("/api/meetings?limit=30&review=true");
    await user().click(screen.getByRole("radio", { name: "Semua" }));
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
  });

  test("an answer that arrives after a newer filter is ignored", async () => {
    const waiting: ((r: Response) => void)[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url === TASKS) return Promise.resolve(jsonResponse([]));
      if (url.includes("from=") || url.includes("limit=1")) return Promise.resolve(jsonResponse([]));
      return new Promise<Response>((resolve) => waiting.push(resolve));
    });
    renderPage();
    await waitFor(() => expect(waiting).toHaveLength(1));
    waiting[0](jsonResponse([meeting()]));
    await screen.findByRole("link", { name: "Review Desain Onboarding" });
    await user().click(screen.getByRole("radio", { name: "Milikku" }));
    await waitFor(() => expect(waiting).toHaveLength(2));
    await user().click(screen.getByRole("radio", { name: "Semua" }));
    await waitFor(() => expect(waiting).toHaveLength(3));
    waiting[2](jsonResponse([meeting({ id: 9, title: "Hasil terbaru" })]));
    expect(await screen.findByRole("link", { name: "Hasil terbaru" })).toBeInTheDocument();
    waiting[1](jsonResponse([meeting({ id: 8, title: "Hasil basi" })]));
    await vi.advanceTimersByTimeAsync(50);
    expect(screen.queryByRole("link", { name: "Hasil basi" })).not.toBeInTheDocument();
  });
});

// --- tugas untukmu -------------------------------------------------------------------

describe("task list", () => {
  const row = (over: Partial<TaskRow> = {}): TaskRow => ({ id: 1, meeting_id: 3, meeting_title: "Review Desain Onboarding", text: "Tinjau prototipe alur daftar", owner_user_id: 1, owner_label: "Rani", due_date: "2026-12-16", done: false, ...over });

  beforeEach(() => vi.setSystemTime(new Date("2026-12-15T03:00:00Z"))); // 10:00 di Jakarta; sehari sebelum jam tetap di atas

  // Kolom tampil begitu rapat termuat; tugas menyusul, jadi tunggu status "Memuat tugas…" hilang.
  const panel = async () => {
    const aside = await screen.findByRole("complementary", { name: "Untukmu" });
    await waitFor(() => expect(within(aside).queryByRole("status")).not.toBeInTheDocument());
    return within(aside);
  };

  beforeEach(() => setCsrfToken("tok"));

  test("task list asks for my open tasks only", async () => {
    const calls = serve({ tasks: [row()] });
    renderPage();
    await panel();
    expect(calls.filter((c) => c.url.startsWith("/api/action-items")).map((c) => c.url)).toEqual([TASKS]);
  });

  test("a task shows its text, due date and the meeting it came from", async () => {
    serve({ tasks: [row({ due_date: "2026-12-18" })] });
    renderPage();
    const p = await panel();
    expect(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ })).not.toBeChecked();
    expect(p.getByText("18 Des")).toHaveClass("num");
    expect(p.getByRole("link", { name: "Review Desain Onboarding" })).toHaveAttribute("href", "/meetings/3");
  });

  test("tasks due today, tomorrow or earlier are flagged", async () => {
    serve({ tasks: [
      row({ id: 1, text: "Tugas lewat", due_date: "2026-12-14" }),
      row({ id: 2, text: "Tugas kini", due_date: "2026-12-15" }),
      row({ id: 3, text: "Tugas esok", due_date: "2026-12-16" }),
      row({ id: 4, text: "Tugas nanti", due_date: "2026-12-20" }),
      row({ id: 5, text: "Tugas lepas", due_date: null }),
    ] });
    renderPage();
    const p = await panel();
    const tag = (text: string) => within(p.getByRole("checkbox", { name: new RegExp(`^${text}`) }).closest("li")!);
    expect(tag("Tugas lewat").getByText("Terlambat")).toBeInTheDocument();
    expect(tag("Tugas kini").getByText("Hari ini")).toBeInTheDocument();
    expect(tag("Tugas esok").getByText("Besok")).toBeInTheDocument();
    expect(tag("Tugas nanti").queryByText(/Terlambat|Hari ini|Besok/)).not.toBeInTheDocument();
    expect(tag("Tugas lepas").getByText("Tanpa tenggat")).toBeInTheDocument();
  });

  test("the day boundary follows Jakarta, not UTC", async () => {
    vi.setSystemTime(new Date("2026-12-15T17:30:00Z")); // sudah 16 Des 00:30 di Jakarta
    serve({ tasks: [row({ text: "Tugas geser", due_date: "2026-12-16" })] });
    renderPage();
    const p = await panel();
    expect(within(p.getByRole("checkbox", { name: /^Tugas geser/ }).closest("li")!).getByText("Hari ini")).toBeInTheDocument();
  });

  test("ticking a task patches it and strikes it through but keeps it in view", async () => {
    const calls = serve({ tasks: [row()] });
    renderPage();
    const p = await panel();
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ url: "/api/action-items/1", body: { done: true } }));
    const box = p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ });
    expect(box).toBeChecked();
    expect(box.closest("li")).toHaveAttribute("data-done", "true");
  });

  test("a failed save puts the tick back and says so", async () => {
    serve({ tasks: [row()], patch: () => jsonResponse({ detail: "x" }, 500) });
    renderPage();
    const p = await panel();
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ }));
    await waitFor(() => expect(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ })).not.toBeChecked());
    expect(await p.findByRole("alert")).toHaveTextContent(/tidak bisa menyimpan/i);
  });

  test("a done task can be unticked again", async () => {
    const calls = serve({ tasks: [row()] });
    renderPage();
    const p = await panel();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ }));
    await user.click(p.getByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ done: true }, { done: false }]));
  });

  test("with no open task the list says so instead of staying blank", async () => {
    serve({ tasks: [] });
    renderPage();
    expect((await panel()).getByText(/belum ada tugas untukmu/i)).toBeInTheDocument();
  });

  test("a task list that cannot load is recoverable and does not hide the meetings", async () => {
    let attempts = 0;
    serve();
    const base = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input) === TASKS) return ++attempts === 1 ? jsonResponse({ detail: "x" }, 500) : jsonResponse([row()]);
      return base(input, init);
    });
    renderPage();
    expect(await screen.findByRole("link", { name: "Review Desain Onboarding" })).toBeInTheDocument();
    const p = await panel();
    expect(await p.findByRole("alert")).toHaveTextContent(/tidak bisa memuat tugas/i);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(p.getByRole("button", { name: "Coba lagi" }));
    expect(await p.findByRole("checkbox", { name: /^Tinjau prototipe alur daftar/ })).toBeInTheDocument();
  });

});


// --- Tanya Comi di Beranda -----------------------------------------------------------------------------

describe("ask panel", () => {
  const panel = async () => within(await screen.findByRole("region", { name: "Tanya Comi" }));

  test("Beranda offers Comi next to the tasks, with her idle face", async () => {
    serve();
    renderPage();
    const p = await panel();
    expect(p.getByRole("img", { name: "Comi, asisten rapat, siap membantu" })).toBeInTheDocument();
    expect(p.getByRole("link", { name: "Tanya Comi" })).toHaveAttribute("href", "/assistant");
    expect(p.getByText(/Menjawab dari rapat yang kamu hadiri/)).toBeInTheDocument();
  });

  test("each suggestion links to the assistant with the question to prefill", async () => {
    serve();
    renderPage();
    const p = await panel();
    expect(p.getByRole("link", { name: "Apa hasil rapat kemarin?" })).toHaveAttribute("href", "/assistant?q=Apa%20hasil%20rapat%20kemarin%3F");
    expect(p.getByRole("link", { name: "Tugasku minggu ini" })).toHaveAttribute("href", "/assistant?q=Tugasku%20minggu%20ini");
  });

  test("the side column holds the week, the tasks and Comi, in that order", async () => {
    serve();
    renderPage();
    const aside = await screen.findByRole("complementary", { name: "Untukmu" });
    const order = [...aside.querySelectorAll("section, [role=region]")].map((s) => s.getAttribute("aria-label") ?? s.getAttribute("aria-labelledby"));
    expect(order).toEqual(["minggu-judul", "tugas-judul", "Tanya Comi"]);
  });
});
