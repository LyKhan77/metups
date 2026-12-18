import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, vi } from "vitest";
import DayFeed from "@/components/DayFeed";
import MeetingCard from "@/components/MeetingCard";
import type { MeetingListItem } from "@/lib/types";
import { jsonResponse, routeFetch } from "./helpers";

const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Orang ${String.fromCharCode(65 + i)}Lain` }));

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

// --- kartu rapat --------------------------------------------------------------------------------

describe("MeetingCard", () => {
  test("links to the meeting and shows title, Jakarta time with duration, recap and counts", () => {
    render(<MeetingCard meeting={item()} />);
    const link = screen.getByRole("link", { name: "Review Desain Onboarding" });
    expect(link).toHaveAttribute("href", "/meetings/3");
    expect(screen.getByText("14:00 · 48 mnt")).toHaveClass("num");
    expect(screen.getByText("Alur daftar dipangkas jadi tiga langkah.")).toBeInTheDocument();
    expect(screen.getByText("2 keputusan · 3 tugas")).toBeInTheDocument();
    expect(screen.getByText("Selesai")).toBeInTheDocument();
  });

  test("the whole card is one link target (a single link in the card)", () => {
    render(<MeetingCard meeting={item()} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  test.each([
    ["uploading", "Belum ada audio"],
    ["queued", "Menunggu"],
    ["processing", "Diproses"],
    ["done", "Selesai"],
    ["failed", "Gagal"],
  ] as const)("status %s is labelled %s", (status, label) => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    render(<MeetingCard meeting={item({ status })} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  test("a failed card uses the danger tone and a finished one the success tone", () => {
    const { rerender } = render(<MeetingCard meeting={item({ status: "failed" })} />);
    expect(screen.getByText("Gagal")).toHaveClass("danger");
    rerender(<MeetingCard meeting={item({ status: "done" })} />);
    expect(screen.getByText("Selesai")).toHaveClass("success");
  });

  test.each([
    [{ status: "done", recap: null, decision_count: 0, task_count: 0 }, "Belum ada rekap."],
    [{ status: "failed", recap: null }, "Pemrosesan gagal."],
    [{ status: "uploading", recap: null }, "Belum ada audio."],
    [{ status: "queued", recap: null }, "Rekap menyusul setelah selesai."],
  ] as const)("without a recap, %j explains why in the footer", (over, text) => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    render(<MeetingCard meeting={item(over as Partial<MeetingListItem>)} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  test("a recap that already exists is shown whatever the status says (e.g. a regenerated one)", () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    render(<MeetingCard meeting={item({ status: "failed", recap: "Rekap versi lama." })} />);
    expect(screen.getByText("Rekap versi lama.")).toBeInTheDocument();
    expect(screen.queryByText("Pemrosesan gagal.")).not.toBeInTheDocument();
  });

  test("counts are singular-neutral and leave out a zero part", () => {
    const { rerender } = render(<MeetingCard meeting={item({ decision_count: 0, task_count: 4 })} />);
    expect(screen.getByText("4 tugas")).toBeInTheDocument();
    rerender(<MeetingCard meeting={item({ decision_count: 1, task_count: 0 })} />);
    expect(screen.getByText("1 keputusan")).toBeInTheDocument();
  });

  test("a done meeting with an unnamed speaker says so", () => {
    render(<MeetingCard meeting={item({ unnamed_speakers: 2 })} />);
    expect(screen.getByText("2 belum dikenali")).toBeInTheDocument();
  });

  test("participants show as labelled avatars, capped with a +N counter", () => {
    render(<MeetingCard meeting={item({ participants: people(8) })} />);
    expect(screen.getAllByRole("img")).toHaveLength(5);
    expect(screen.getByText("+3")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Orang ALain" })).toBeInTheDocument();
  });

  test("the same person gets the same colour in every card", () => {
    render(
      <>
        <MeetingCard meeting={item({ id: 1 })} />
        <MeetingCard meeting={item({ id: 2 })} />
      </>,
    );
    const colours = screen.getAllByRole("img", { name: "Rani Wulandari" }).map((n) => n.style.getPropertyValue("--c"));
    expect(colours).toHaveLength(2);
    expect(new Set(colours).size).toBe(1);
    expect(colours[0]).toMatch(/^var\(--speaker-/);
  });
});

// --- pemrosesan: progres dan polling ------------------------------------------------------------

const jobStatus = (over = {}) => ({ state: "running", stage: "diarize", progress: 0.62, error: null, ...over });

describe("processing cards", () => {
  // shouldAdvanceTime: waitFor/findBy milik Testing Library bergantung pada jam yang berjalan.
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());
  const calls = (spy: ReturnType<typeof routeFetch>) => spy.mock.calls.length;

  test("shows progress and polls every 3 seconds", async () => {
    const spy = routeFetch({ "/api/meetings/3/status": () => jsonResponse(jobStatus()) });
    render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    expect(await screen.findByRole("progressbar", { name: "Progres pemrosesan" })).toHaveAttribute("aria-valuenow", "62");
    expect(screen.getByText(/Memisahkan pembicara/)).toBeInTheDocument();
    expect(calls(spy)).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls(spy)).toBe(2);
  });

  test("a queued card shows 'Menunggu' while the worker has not started", async () => {
    routeFetch({ "/api/meetings/3/status": () => jsonResponse(jobStatus({ state: "queued", stage: null, progress: 0 })) });
    render(<MeetingCard meeting={item({ status: "queued", recap: null })} />);
    expect(await screen.findByText("Menunggu")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  test("when the job finishes the card turns 'Selesai' and polling stops", async () => {
    const answers = [jobStatus(), jobStatus({ state: "done", stage: null, progress: 1 })];
    const spy = routeFetch({ "/api/meetings/3/status": () => jsonResponse(answers.shift() ?? answers[0]) });
    render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    await screen.findByRole("progressbar");
    await vi.advanceTimersByTimeAsync(3000);
    expect(await screen.findByText("Selesai")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    const n = calls(spy);
    await vi.advanceTimersByTimeAsync(10000);
    expect(calls(spy)).toBe(n);
  });

  test("a failed job turns the card 'Gagal' and stops polling", async () => {
    const spy = routeFetch({ "/api/meetings/3/status": () => jsonResponse(jobStatus({ state: "failed", error: "convert: ffmpeg gagal" })) });
    render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    expect(await screen.findByText("Gagal")).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(10000);
    expect(calls(spy)).toBe(1);
  });

  test("polling stops on unmount", async () => {
    const spy = routeFetch({ "/api/meetings/3/status": () => jsonResponse(jobStatus()) });
    const { unmount } = render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    await screen.findByRole("progressbar");
    unmount();
    await vi.advanceTimersByTimeAsync(10000);
    expect(calls(spy)).toBe(1);
  });

  test("cards that are done or waiting for audio never poll", async () => {
    const spy = routeFetch({});
    render(
      <>
        <MeetingCard meeting={item({ id: 1, status: "done" })} />
        <MeetingCard meeting={item({ id: 2, status: "uploading", recap: null })} />
      </>,
    );
    await vi.advanceTimersByTimeAsync(10000);
    expect(calls(spy)).toBe(0);
  });

  test("a transient network error does not stop polling", async () => {
    let n = 0;
    const spy = routeFetch({
      "/api/meetings/3/status": () => {
        if (++n === 1) throw new TypeError("Failed to fetch");
        return jsonResponse(jobStatus());
      },
    });
    render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "62");
    expect(calls(spy)).toBe(2);
  });

  test("progress is clamped to 0-100", async () => {
    routeFetch({ "/api/meetings/3/status": () => jsonResponse(jobStatus({ progress: 1.4 })) });
    render(<MeetingCard meeting={item({ status: "processing", recap: null })} />);
    expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
});

// --- umpan per hari -----------------------------------------------------------------------------

describe("DayFeed", () => {
  const TODAY = "2026-12-16";

  test("shows a heading per day, newest first, with the cards under their own day", () => {
    render(
      <DayFeed
        today={TODAY}
        meetings={[
          item({ id: 1, title: "Tadi pagi", started_at: "2026-12-16T01:00:00Z" }),
          item({ id: 2, title: "Kemarin siang", started_at: "2026-12-15T05:00:00Z" }),
          item({ id: 3, title: "Senin pagi", started_at: "2026-12-14T02:30:00Z" }),
          item({ id: 4, title: "Senin siang", started_at: "2026-12-14T07:00:00Z" }),
        ]}
      />,
    );
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["Hari iniRabu, 16 Des", "KemarinSelasa, 15 Des", "Senin, 14 Des"]);
    const monday = headings[2].closest("section")!;
    expect(within(monday).getAllByRole("link").map((a) => a.textContent)).toEqual(["Senin pagi", "Senin siang"]);
    expect(within(headings[0].closest("section")!).getByRole("link", { name: "Tadi pagi" })).toBeInTheDocument();
  });

  test("an empty list renders nothing", () => {
    const { container } = render(<DayFeed today={TODAY} meetings={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

// Tinjau visual 390 px: judul kartu terhimpit menjadi satu kata per baris oleh chip status di sebelahnya, dan chip "Perlu dicek · N" patah tiga baris.
describe("layar sempit", () => {
  test("the card header wraps so the status drops below the title instead of squeezing it", async () => {
    const { cssOf } = await import("./helpers");
    const css = cssOf("MeetingCard");
    expect(css).toMatch(/\.top\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.heading\s*\{[^}]*flex:\s*1 1 \d+px/);
  });

  test("segmented control labels never break across lines and the control shrinks its padding on phones", async () => {
    const { cssOf } = await import("./helpers");
    const css = cssOf("Seg");
    expect(css).toMatch(/\.seg button\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*\.seg button\s*\{[^}]*padding:/);
  });
});
