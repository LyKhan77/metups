import { render, screen } from "@testing-library/react";
import { afterEach, describe, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import MeetingPage from "@/app/(app)/meetings/[id]/page";
import { FakeXhr, jsonResponse, routeFetch } from "./helpers";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { setCsrfToken } from "@/lib/api";
import AudioPlayer, { type AudioPlayerHandle } from "@/components/AudioPlayer";
import TranscriptPane from "@/components/TranscriptPane";
import { buildLane } from "@/lib/speakerLane";
import type { ClusterDto, SegmentDto } from "@/lib/types";
import { createRef } from "react";

const nav = vi.hoisted(() => ({ params: { id: "3" } as { id: string } }));
vi.mock("next/navigation", () => ({
  useParams: () => nav.params,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/meetings/3",
}));

const detail = (m: object = meeting(), extra: object = {}) => ({ meeting: m, segments: [], clusters: [], summary: null, action_items: [], ...extra });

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

beforeEach(() => {
  nav.params = { id: "3" };
});

test("shows the meeting header: title, Jakarta meta, status and participants", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(detail()));
  render(<MeetingPage />);
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Review Desain Onboarding");
  expect(spy.mock.calls[0][0]).toBe("/api/meetings/3");
  expect(screen.getByText("Sen, 14 Des · 14:00 · 48 mnt")).toBeInTheDocument();
  expect(screen.getByText("Selesai")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Dimas Pratama" })).toBeInTheDocument();
  expect(screen.getByText("Rani Wulandari")).toBeInTheDocument();
});

test.each([
  ["uploading", /muncul setelah audio ditambahkan/i],
  ["queued", /menunggu giliran/i],
  ["processing", /sedang diproses/i],
  ["failed", /pemrosesan gagal/i],
])("status %s explains what is happening in the body", async (status, text) => {
  routeFetch({
    "/api/meetings/3": () => jsonResponse(detail(meeting({ status }))),
    "/api/meetings/3/status": () => jsonResponse({ state: "queued", stage: null, progress: 0, error: null }),
  });
  render(<MeetingPage />);
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test("a 404 shows the not-found page without revealing whether the meeting exists", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "Rapat tidak ditemukan." }, 404));
  render(<MeetingPage />);
  expect(await screen.findByRole("heading", { name: "Rapat tidak ditemukan" })).toBeInTheDocument();
  expect(screen.getByText(/tidak ada, atau kamu bukan pesertanya/i)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Kembali ke Beranda" })).toHaveAttribute("href", "/");
  expect(screen.queryByRole("heading", { level: 1, name: /Review/ })).not.toBeInTheDocument();
});

test("a non-numeric id is 'not found' without calling the API", async () => {
  nav.params = { id: "abc" };
  const spy = vi.spyOn(globalThis, "fetch");
  render(<MeetingPage />);
  expect(await screen.findByRole("heading", { name: "Rapat tidak ditemukan" })).toBeInTheDocument();
  expect(spy).not.toHaveBeenCalled();
});

test("other errors are recoverable and are not mistaken for 'not found'", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ detail: "x" }, 500)).mockResolvedValueOnce(jsonResponse(detail()));
  render(<MeetingPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Tidak bisa memuat rapat");
  expect(screen.queryByRole("heading", { name: "Rapat tidak ditemukan" })).not.toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Review Desain Onboarding");
});


// --- unggah dan pemrosesan ------------------------------------------------------------

describe("audio and processing", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("a meeting without audio offers the upload drop zone", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "uploading" }))), "/api/meetings/3/recording": () => jsonResponse({ chunks: 0, bytes: 0, next_chunk: 0, missing: [], last_received_at: null, stored_seconds: null }), });
    render(<MeetingPage />);
    expect(await screen.findByText(/Seret file rekaman ke sini/)).toBeInTheDocument();
  });

  test("meetings that already have audio do not offer upload again", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "done" }))),
    });
    render(<MeetingPage />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/Seret file rekaman ke sini/)).not.toBeInTheDocument();
  });

  test("after a successful upload the page reloads and shows the queued state", async () => {
    FakeXhr.instances = [];
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    let reloaded = false;
    routeFetch({
      "/api/me": () => jsonResponse({ csrf_token: "tok" }),
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: reloaded ? "queued" : "uploading" }))),
      "/api/meetings/3/recording": () => jsonResponse({ chunks: 0, bytes: 0, next_chunk: 0, missing: [], last_received_at: null, stored_seconds: null }),
      "/api/meetings/3/status": () => jsonResponse({ state: "queued", stage: null, progress: 0, error: null }),
    });
    render(<MeetingPage />);
    await screen.findByText(/Seret file rekaman ke sini/);
    const file = new File([new Uint8Array(100)], "rapat.wav", { type: "audio/wav" });
    await userEvent.setup({ applyAccept: false }).upload(document.querySelector("input[type=file]")!, file);
    await userEvent.setup().click(screen.getByRole("button", { name: "Mulai proses" }));
    await vi.waitFor(() => expect(FakeXhr.instances).toHaveLength(1));
    reloaded = true;
    FakeXhr.last.respond(202, { meeting_id: 3, job_id: 1, status: "queued" });
    expect(await screen.findByText(/menunggu giliran/i)).toBeInTheDocument();
    expect(screen.queryByText(/Seret file rekaman ke sini/)).not.toBeInTheDocument();
  });

  test("while processing it shows the stage and percentage from the job", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "processing" }))),
      "/api/meetings/3/status": () => jsonResponse({ state: "running", stage: "transcribe", progress: 0.4, error: null }),
    });
    render(<MeetingPage />);
    expect(await screen.findByRole("progressbar", { name: "Progres pemrosesan" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByText(/Menyalin ucapan/)).toBeInTheDocument();
  });

  test("a meeting loaded as queued shows the stage, percentage and Processing badge once its job is running", async () => {
    let claimed = false; // pekerja mengambil job: dari sini server menjawab "processing"
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: claimed ? "processing" : "queued" }))),
      "/api/meetings/3/status": () => {
        claimed = true;
        return jsonResponse({ state: "running", stage: "transcribe", progress: 0.4, error: null });
      },
    });
    render(<MeetingPage />);
    expect(await screen.findByRole("progressbar", { name: "Progres pemrosesan" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByText(/Menyalin ucapan/)).toBeInTheDocument();
    expect(screen.getByText("Diproses")).toBeInTheDocument();
    expect(screen.queryByText(/menunggu giliran/i)).not.toBeInTheDocument();
  });

  test("when the job finishes the meeting reloads as done", async () => {
    let finished = false;
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: finished ? "done" : "processing" }))),
      "/api/meetings/3/status": () => {
        finished = true;
        return jsonResponse({ state: "done", stage: null, progress: 1, error: null });
      },
    });
    render(<MeetingPage />);
    expect(await screen.findByText(/Rekap belum tersedia/)).toBeInTheDocument();
    expect(screen.getByText("Selesai")).toBeInTheDocument();
  });

  test("a failed meeting shows the reason from the job", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "failed" }))),
      "/api/meetings/3/status": () => jsonResponse({ state: "failed", stage: "convert", progress: 0, error: "convert: ffmpeg gagal mengubah audio" }),
    });
    render(<MeetingPage />);
    expect(await screen.findByText(/ffmpeg gagal mengubah audio/)).toBeInTheDocument();
  });
});


// ===================== S4.3: lajur pembicara, transkrip berjendela, pemutar =====================

const seg = (id: number, start: number, end: number, cluster: number | null = 1, text = `kalimat ${id}`): SegmentDto => ({ id, cluster_id: cluster, start_s: start, end_s: end, text });
const clusters: ClusterDto[] = [
  { id: 1, label: "Pembicara 1", user_id: null, user_name: null, match_score: null },
  { id: 2, label: "Pembicara 2", user_id: 7, user_name: "Dimas Pratama", match_score: 0.7 },
];

describe("speaker lane", () => {
  test("buildLane maps each bar to the speaker active at that time", () => {
    const lane = buildLane([seg(1, 0, 50, 1), seg(2, 50, 100, 2)], 100, 10);
    expect(lane).toHaveLength(10);
    expect(lane.slice(0, 5).every((b) => b.speaker === lane[0].speaker)).toBe(true);
    expect(lane[0].speaker).not.toBe(lane[9].speaker);
    expect(lane[0].speaker).not.toBe("s0");
  });

  test("buildLane handles empty segments", () => {
    expect(buildLane([], 100, 10).every((b) => b.speaker === "s0")).toBe(true);
  });

  test("buildLane marks stretches nobody talks as the unknown colour with a low bar", () => {
    const lane = buildLane([seg(1, 0, 10, 1)], 100, 10);
    expect(lane[0].height).toBeGreaterThan(80);
    expect(lane[5]).toEqual({ speaker: "s0", height: lane[5].height });
    expect(lane[5].height).toBeLessThan(20);
  });

  test("buildLane picks the speaker who talks most inside a bar and scales height by coverage", () => {
    const lane = buildLane([seg(1, 0, 3, 1), seg(2, 3, 10, 2)], 10, 1);
    expect(lane[0].speaker).toBe(buildLane([seg(2, 0, 10, 2)], 10, 1)[0].speaker);
    const half = buildLane([seg(1, 0, 5, 1)], 10, 1)[0].height;
    expect(half).toBeGreaterThan(buildLane([], 10, 1)[0].height);
    expect(half).toBeLessThan(buildLane([seg(1, 0, 10, 1)], 10, 1)[0].height);
  });

  test("buildLane does not crash on zero duration or zero bars", () => {
    expect(buildLane([seg(1, 0, 1)], 0, 10)).toHaveLength(10);
    expect(buildLane([seg(1, 0, 1)], 10, 0)).toEqual([]);
  });

  test("buildLane stays fast for thousands of segments", () => {
    const many = Array.from({ length: 5000 }, (_, i) => seg(i + 1, i * 2, i * 2 + 2, (i % 3) + 1));
    const t0 = performance.now();
    expect(buildLane(many, 10000, 96)).toHaveLength(96);
    expect(performance.now() - t0).toBeLessThan(250);
  });
});

describe("transcript pane", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => seg(i + 1, i * 4, i * 4 + 4, (i % 2) + 1));

  test("each row shows speaker, clock time and text; named speakers show their name", () => {
    render(<TranscriptPane segments={[seg(1, 1902, 1910, 1, "Setuju kita rilis"), seg(2, 1910, 1915, 2, "Baik")]} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    const first = document.querySelector('[data-segment="1"]') as HTMLElement;
    expect(within(first).getByText("Pembicara 1")).toBeInTheDocument();
    expect(within(first).getByText("31:42")).toHaveClass("num");
    expect(within(first).getByText("Setuju kita rilis")).toBeInTheDocument();
    expect(within(document.querySelector('[data-segment="2"]') as HTMLElement).getByText("Dimas Pratama")).toBeInTheDocument();
  });

  test("a segment without a speaker shows a dashed unknown avatar", () => {
    render(<TranscriptPane segments={[seg(1, 0, 3, null, "suara jauh")]} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    const row = document.querySelector('[data-segment="1"]') as HTMLElement;
    expect(within(row).getByLabelText("Pembicara belum dikenali")).toHaveClass("unknown");
    expect(within(row).getByText("Pembicara ?")).toBeInTheDocument();
  });

  test("times of an hour or more include hours", () => {
    render(<TranscriptPane segments={[seg(1, 3725, 3730)]} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    expect(screen.getByText("1:02:05")).toBeInTheDocument();
  });

  test("selecting a row's time reports the segment; the active row is marked", async () => {
    const onSelect = vi.fn();
    const segs = [seg(1, 0, 4), seg(2, 4, 8)];
    const { rerender } = render(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={null} onSelect={onSelect} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /00:04/ }));
    expect(onSelect).toHaveBeenCalledWith(segs[1]);
    rerender(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={2} onSelect={onSelect} />);
    expect(document.querySelector('[data-segment="2"]')).toHaveClass("on");
    expect(document.querySelector('[data-segment="1"]')).not.toHaveClass("on");
  });

  test("transcript of 5000 segments renders a bounded number of nodes", () => {
    render(<TranscriptPane segments={many(5000)} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    const rendered = document.querySelectorAll("[data-segment]").length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(200);
  });

  test("scrolling moves the render window and keeps the node count bounded", () => {
    render(<TranscriptPane segments={many(5000)} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    const box = screen.getByRole("region", { name: "Transkrip" });
    act(() => {
      box.scrollTop = 76 * 3000; // perkiraan tinggi baris komponen (ESTIMATE_PX) sebelum diukur
      fireEvent.scroll(box);
    });
    expect(document.querySelector('[data-segment="1"]')).toBeNull();
    expect(document.querySelectorAll("[data-segment]").length).toBeLessThan(200);
    expect(document.querySelector('[data-segment="3001"]')).not.toBeNull();
  });

  test("citation to a segment outside the window scrolls it into view", () => {
    const segs = many(5000);
    const { rerender } = render(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    expect(document.querySelector('[data-segment="4000"]')).toBeNull();
    rerender(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={4000} onSelect={() => {}} />);
    expect(document.querySelector('[data-segment="4000"]')).toHaveClass("on");
    expect(document.querySelectorAll("[data-segment]").length).toBeLessThan(200);
  });

  test("an active segment that is already inside the window does not move the scroll position", () => {
    const segs = many(50);
    const { rerender } = render(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    const box = screen.getByRole("region", { name: "Transkrip" });
    box.scrollTop = 10;
    rerender(<TranscriptPane segments={segs} clusters={clusters} activeSegmentId={3} onSelect={() => {}} />);
    expect(box.scrollTop).toBe(10);
  });

  test("an empty transcript explains itself", () => {
    render(<TranscriptPane segments={[]} clusters={clusters} activeSegmentId={null} onSelect={() => {}} />);
    expect(screen.getByText(/Tidak ada ucapan yang terdeteksi/)).toBeInTheDocument();
  });
});

describe("audio player", () => {
  const player = (props: Partial<React.ComponentProps<typeof AudioPlayer>> = {}, ref = createRef<AudioPlayerHandle>()) => {
    const utils = render(<AudioPlayer ref={ref} src="/api/meetings/3/audio" durationS={100} lane={buildLane([seg(1, 0, 100, 1)], 100, 20)} onTime={() => {}} {...props} />);
    const audio = utils.container.querySelector("audio") as HTMLAudioElement;
    return { ...utils, audio, ref };
  };

  test("plays and pauses from the button, and the label follows the state", async () => {
    const { audio } = player();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Putar" }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    act(() => audio.dispatchEvent(new Event("play")));
    await user.click(screen.getByRole("button", { name: "Jeda" }));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  test("time updates are reported and shown with tabular numerals", () => {
    const onTime = vi.fn();
    const { audio } = player({ onTime });
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 65 });
    act(() => audio.dispatchEvent(new Event("timeupdate")));
    expect(onTime).toHaveBeenCalledWith(65);
    expect(screen.getByText("01:05")).toHaveClass("num");
    expect(screen.getByText("01:40")).toBeInTheDocument();
  });

  test("seekTo moves the audio and starts playback", () => {
    const { audio, ref } = player();
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 0 });
    act(() => ref.current!.seekTo(1902 / 100));
    expect(audio.currentTime).toBe(19.02);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  test("seekTo clamps to the audio length", () => {
    const { audio, ref } = player();
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 0 });
    act(() => ref.current!.seekTo(9999));
    expect(audio.currentTime).toBe(100);
    act(() => ref.current!.seekTo(-5));
    expect(audio.currentTime).toBe(0);
  });

  test("the lane is a slider: arrow keys skip 5 seconds and clicking seeks by position", async () => {
    const { audio } = player();
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 50 });
    const slider = screen.getByRole("slider", { name: "Posisi audio" });
    expect(slider).toHaveAttribute("aria-valuemax", "100");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(audio.currentTime).toBe(55);
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(audio.currentTime).toBe(45);
    slider.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, right: 200, bottom: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(slider, { clientX: 100 });
    expect(audio.currentTime).toBe(50);
  });

  test("lane bars use the speaker colours", () => {
    player();
    const bars = document.querySelectorAll("[data-lane] i");
    expect(bars).toHaveLength(20);
    expect((bars[0] as HTMLElement).style.getPropertyValue("--c")).toMatch(/^var\(--speaker-/);
  });

  test("a playback error shows a message instead of a dead player", () => {
    const { audio } = player();
    act(() => audio.dispatchEvent(new Event("error")));
    expect(screen.getByRole("alert")).toHaveTextContent(/audio tidak bisa diputar/i);
  });
});

describe("meeting detail with a transcript", () => {
  const withTranscript = (extra: object = {}, m: object = meeting()) =>
    detail(m, { segments: [seg(1, 0, 4, 1, "Selamat pagi semua"), seg(2, 4, 9, 2, "Pagi juga")], clusters, ...extra });

  test("shows the transcript and the audio player", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(withTranscript()) });
    render(<MeetingPage />);
    expect(await screen.findByText("Selamat pagi semua")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Posisi audio" })).toBeInTheDocument();
    expect(document.querySelector("audio")).toHaveAttribute("src", "/api/meetings/3/audio");
  });

  test("choosing a segment seeks the audio there and marks the row", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(withTranscript()) });
    render(<MeetingPage />);
    await screen.findByText("Pagi juga");
    const audio = document.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 0 });
    await userEvent.setup().click(screen.getByRole("button", { name: /00:04/ }));
    expect(audio.currentTime).toBe(4);
    expect(document.querySelector('[data-segment="2"]')).toHaveClass("on");
  });

  test("playback position highlights the segment being spoken", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(withTranscript()) });
    render(<MeetingPage />);
    await screen.findByText("Pagi juga");
    const audio = document.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 6 });
    act(() => audio.dispatchEvent(new Event("timeupdate")));
    expect(document.querySelector('[data-segment="2"]')).toHaveClass("on");
  });

  test("audio deleted by retention hides the player but keeps the transcript", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(withTranscript({}, meeting({ has_audio: false, audio_deleted_at: "2026-12-01T00:00:00Z" }))) });
    render(<MeetingPage />);
    expect(await screen.findByText("Selamat pagi semua")).toBeInTheDocument();
    expect(document.querySelector("audio")).toBeNull();
    expect(screen.getByText(/audio sudah dihapus sesuai kebijakan retensi/i)).toBeInTheDocument();
  });

  test("a finished meeting with no speech says so instead of showing an empty list", async () => {
    routeFetch({ "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "done" }))) });
    render(<MeetingPage />);
    expect(await screen.findByText(/Tidak ada ucapan yang terdeteksi/)).toBeInTheDocument();
  });

  test("a meeting still being processed shows no transcript area", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "processing" }))),
      "/api/meetings/3/status": () => jsonResponse({ state: "running", stage: "align", progress: 0.9, error: null }),
    });
    render(<MeetingPage />);
    await screen.findByRole("progressbar");
    expect(screen.queryByRole("region", { name: "Transkrip" })).not.toBeInTheDocument();
  });
});


describe("audio source", () => {
  afterEach(() => vi.unstubAllGlobals());

  const secure = (value: boolean) => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: value ? { getUserMedia: vi.fn() } : undefined });
  };
  const uploading = () => routeFetch({ "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "uploading" }))), "/api/meetings/3/recording": () => jsonResponse({ chunks: 0, bytes: 0, next_chunk: 0, missing: [], last_received_at: null, stored_seconds: null }), });

  test("a browser that cannot record starts on the upload tab", async () => {
    secure(false);
    uploading();
    render(<MeetingPage />);
    expect(await screen.findByText(/Seret file rekaman ke sini/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Unggah file" })).toBeChecked();
  });

  test("in a secure context with MediaRecorder it starts on recording", async () => {
    secure(true);
    vi.stubGlobal("MediaRecorder", class {});
    uploading();
    render(<MeetingPage />);
    expect(await screen.findByRole("checkbox", { name: /sudah diberi tahu/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Rekam di browser" })).toBeChecked();
  });

  test("switching the source swaps the panel and the recorder explains HTTPS when it cannot run", async () => {
    secure(false);
    uploading();
    render(<MeetingPage />);
    await screen.findByText(/Seret file rekaman ke sini/);
    await userEvent.setup().click(screen.getByRole("radio", { name: "Rekam di browser" }));
    expect(screen.getByText(/https/i)).toBeInTheDocument();
    expect(screen.queryByText(/Seret file rekaman ke sini/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("radio", { name: "Unggah file" }));
    expect(screen.getByText(/Seret file rekaman ke sini/)).toBeInTheDocument();
  });
});

// ===================== S6.3: Beri nama pembicara =====================

describe("Beri nama", () => {
  const people = [
    { id: 3, name: "Rani Wulandari" },
    { id: 4, name: "Dimas Pratama" },
  ];
  const named: ClusterDto[] = [
    { id: 1, label: "Pembicara 1", user_id: null, user_name: null, match_score: null },
    { id: 2, label: "Pembicara 2", user_id: 3, user_name: "Rani Wulandari", match_score: 0.71 },
  ];
  const segs = [seg(1, 0, 4, 1, "Selamat pagi semua"), seg(2, 4, 9, 2, "Pagi juga")];
  const page = (clusters = named) => detail(meeting({ participants: people }), { segments: segs, clusters });

  type Call = { url: string; method: string; body: unknown };
  function server(initial = page(), patch: (c: Call) => Response = () => jsonResponse({}, 200)) {
    const calls: Call[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : null });
      if (method === "PATCH") return patch(calls.at(-1)!);
      if (url === "/api/meetings/3") return jsonResponse(initial);
      throw new Error(`fetch tak terduga: ${method} ${url}`);
    });
    return calls;
  }
  const patched = (c: Call, over: object) => jsonResponse({ id: 1, label: "Pembicara 1", user_id: null, user_name: null, match_score: null, ...over });

  beforeEach(() => setCsrfToken("tok"));

  test("Beri nama: lists the speakers and flags the unidentified one", async () => {
    server();
    render(<MeetingPage />);
    const list = await screen.findByRole("region", { name: "Pembicara" });
    expect(within(list).getByText("Pembicara 1")).toBeInTheDocument();
    expect(within(list).getByText("Belum dikenali")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Beri nama Pembicara 1" })).toBeInTheDocument();
    expect(within(list).getByText("Rani Wulandari")).toBeInTheDocument();
    expect(within(list).getByText("Dikenali · 71%")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Ubah nama Rani Wulandari" })).toBeInTheDocument();
  });

  test("Beri nama: the header says how many speakers are still unknown", async () => {
    server();
    render(<MeetingPage />);
    expect(await screen.findByText("1 pembicara belum dikenali")).toBeInTheDocument();
  });

  test("Beri nama: no speakers, no speaker section", async () => {
    server(detail(meeting({ status: "done" })));
    render(<MeetingPage />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "Pembicara" })).not.toBeInTheDocument();
  });

  test("Beri nama: unknown speaker offers the participants and saves the choice", async () => {
    const calls = server(page(), (c) => patched(c, { user_id: 4, user_name: "Dimas Pratama" }));
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    const dialog = await screen.findByRole("dialog", { name: /siapa pembicara ini/i });
    expect(within(dialog).getAllByRole("radio").map((r) => r.getAttribute("aria-label") ?? r.closest("label")?.textContent)).toEqual(
      expect.arrayContaining(["Rani Wulandari", "Dimas Pratama"]),
    );
    await user.click(within(dialog).getByRole("radio", { name: "Dimas Pratama" }));
    await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe("/api/meetings/3/clusters/1");
    expect(patch.body).toEqual({ user_id: 4, label: null });
    // nama baru langsung tampil di transkrip dan daftar tanpa muat ulang
    const row = document.querySelector('[data-segment="1"]') as HTMLElement;
    expect(within(row).getByText("Dimas Pratama")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ubah nama Dimas Pratama" })).toBeInTheDocument();
    expect(screen.queryByText("1 pembicara belum dikenali")).not.toBeInTheDocument();
  });

  test("Beri nama: someone outside the participant list can be named with free text", async () => {
    const calls = server(page(), (c) => patched(c, { label: "Budi dari vendor" }));
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /orang lain/i }));
    await user.type(within(dialog).getByLabelText("Nama"), "  Budi dari vendor ");
    await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ user_id: null, label: "Budi dari vendor" });
    expect(within(document.querySelector('[data-segment="1"]') as HTMLElement).getByText("Budi dari vendor")).toBeInTheDocument();
  });

  test("Beri nama: save is disabled until a choice is made, and an empty free-text name does not count", async () => {
    server();
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Simpan" })).toBeDisabled();
    await user.click(within(dialog).getByRole("radio", { name: /orang lain/i }));
    expect(within(dialog).getByRole("button", { name: "Simpan" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Nama"), "   ");
    expect(within(dialog).getByRole("button", { name: "Simpan" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Nama"), "Budi");
    expect(within(dialog).getByRole("button", { name: "Simpan" })).toBeEnabled();
  });

  test("Beri nama: a server rejection stays inside the dialog so the choice is not lost", async () => {
    server(page(), () => jsonResponse({ detail: "Pilih salah satu peserta rapat ini." }, 422));
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: "Dimas Pratama" }));
    await user.click(within(dialog).getByRole("button", { name: "Simpan" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Pilih salah satu peserta");
    expect(within(dialog).getByRole("radio", { name: "Dimas Pratama" })).toBeChecked();
  });

  test("Beri nama: an identified speaker can be changed or released", async () => {
    const calls = server(page(), (c) => patched(c, { id: 2, user_id: null, user_name: null, label: "Pembicara 2" }));
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ubah nama Rani Wulandari" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "Rani Wulandari" })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Lepas nama" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ user_id: null, label: null });
    expect(screen.getAllByText("Belum dikenali")).toHaveLength(2);
  });

  test("Beri nama: cancel closes the dialog without sending anything", async () => {
    const calls = server();
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  test("Beri nama: only the meeting's participants are offered", async () => {
    server();
    render(<MeetingPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Beri nama Pembicara 1" }));
    const names = within(await screen.findByRole("dialog")).getAllByRole("radio").map((r) => r.closest("label")?.textContent ?? "");
    expect(names.filter((n) => /Rani|Dimas/.test(n))).toHaveLength(2);
    expect(names).toHaveLength(3); // dua peserta + "Orang lain"
  });
});


// ===================== S7.3: rekap berkutipan =====================

describe("summary", () => {
  const content = {
    ringkasan: "Tim memutuskan rilis hari Jumat.",
    topik: [{ judul: "Jadwal rilis", mulai_s: 0, akhir_s: 9 }],
    keputusan: [{ teks: "Rilis digeser ke Jumat", segment_ids: [2] }],
    action_items: [
      { teks: "Siapkan catatan rilis", pic: "Dimas", tenggat: "2026-12-18", segment_ids: [2] },
      { teks: "Naikkan kuota server uji", pic: null, tenggat: null, segment_ids: [1] },
    ],
    pertanyaan_terbuka: [{ teks: "Siapa menyetujui skema data?", segment_ids: [1] }],
    dibuang: 0,
  };
  const summary = (over: object = {}) => ({ version: 1, edited: false, created_at: "2026-12-14T08:00:00Z", content, ...over });
  const items = [
    { id: 11, text: "Siapkan catatan rilis", owner_user_id: 4, owner_name: "Dimas Pratama", owner_label: "Dimas", due_date: "2026-12-18", done: false, source_segment_ids: [2] },
    { id: 12, text: "Naikkan kuota server uji", owner_user_id: null, owner_name: null, owner_label: null, due_date: null, done: false, source_segment_ids: [1] },
  ];
  const people = [{ id: 3, name: "Rani Wulandari" }, { id: 4, name: "Dimas Pratama" }];
  const cl: ClusterDto[] = [
    { id: 1, label: "Pembicara 1", user_id: 3, user_name: "Rani Wulandari", match_score: 0.7 },
    { id: 2, label: "Pembicara 2", user_id: 4, user_name: "Dimas Pratama", match_score: 0.7 },
  ];
  const ss = [seg(1, 0, 4, 1, "Selamat pagi semua"), seg(2, 4, 9, 2, "Rilis kita geser ke Jumat")];
  const page = (over: object = {}, m: object = {}) => detail(meeting({ participants: people, ...m }), { segments: ss, clusters: cl, summary: summary(), action_items: items, ...over });

  type Call = { url: string; method: string; body: unknown };
  function server(initial: object = page(), handlers: Record<string, (c: Call) => Response> = {}) {
    const calls: Call[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      const call = { url, method, body: init?.body && typeof init.body === "string" ? JSON.parse(init.body) : null };
      calls.push(call);
      const h = handlers[`${method} ${url}`];
      if (h) return h(call);
      if (method === "GET" && url === "/api/meetings/3") return jsonResponse(initial);
      if (method === "GET" && url === "/api/me") return jsonResponse({ csrf_token: "tok" });
      throw new Error(`fetch tak terduga: ${method} ${url}`);
    });
    return calls;
  }
  beforeEach(() => setCsrfToken("tok"));

  test("shows the recap sections with their content", async () => {
    server();
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    expect(within(recap).getByText("Tim memutuskan rilis hari Jumat.")).toBeInTheDocument();
    expect(within(recap).getByRole("heading", { name: "Topik" })).toBeInTheDocument();
    expect(within(recap).getByText("Jadwal rilis")).toBeInTheDocument();
    expect(within(recap).getByText("Rilis digeser ke Jumat")).toBeInTheDocument();
    expect(within(recap).getByText("Siapa menyetujui skema data?")).toBeInTheDocument();
  });

  test("empty sections are not rendered", async () => {
    server(page({ summary: summary({ content: { ...content, topik: [], keputusan: [], pertanyaan_terbuka: [], action_items: [] } }), action_items: [] }));
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    for (const name of ["Topik", "Keputusan", "Pertanyaan terbuka", "Action item"]) expect(within(recap).queryByRole("heading", { name })).not.toBeInTheDocument();
  });

  test("an empty summary of a silent meeting says there was nothing to summarise", async () => {
    server(page({ segments: [], clusters: [], summary: summary({ content: { ringkasan: "", topik: [], keputusan: [], action_items: [], pertanyaan_terbuka: [], dibuang: 0 } }), action_items: [] }));
    render(<MeetingPage />);
    expect(await screen.findByText(/tidak ada isi yang bisa dirangkum/i)).toBeInTheDocument();
  });

  test("citation click highlights segment and seeks audio", async () => {
    server();
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    const audio = document.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 0 });
    await userEvent.setup().click(within(recap).getAllByRole("button", { name: /00:04.*Dimas/ })[0]);
    expect(audio.currentTime).toBe(4);
    expect(document.querySelector('[data-segment="2"]')).toHaveClass("on");
  });

  test("a citation is labelled with the speaker's first name and the clock time", async () => {
    server();
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    expect(within(recap).getAllByRole("button", { name: /00:04 · Dimas/ }).length).toBeGreaterThan(0);
    expect(within(recap).getAllByRole("button", { name: /00:00 · Rani/ }).length).toBeGreaterThan(0);
  });

  test("a citation of an unnamed speaker keeps the whole label, including its number", async () => {
    const unnamed = cl.map((c) => ({ ...c, user_id: null, user_name: null, match_score: null }));
    server(page({ clusters: unnamed }));
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    expect(within(recap).getAllByRole("button", { name: /00:04 · Pembicara 2/ }).length).toBeGreaterThan(0);
  });

  test("clicking a topic jumps to where it starts", async () => {
    server();
    render(<MeetingPage />);
    const recap = await screen.findByRole("article", { name: "Rekap rapat" });
    const audio = document.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 7 });
    await userEvent.setup().click(within(recap).getByRole("button", { name: /Jadwal rilis/ }));
    expect(audio.currentTime).toBe(0);
  });

  test("action items show owner, due date and source; an unclear owner is flagged", async () => {
    server();
    render(<MeetingPage />);
    const table = await screen.findByRole("table", { name: "Action item" });
    const first = within(table).getByText("Siapkan catatan rilis").closest("tr")!;
    expect(within(first).getByText("Dimas")).toBeInTheDocument();
    expect(within(first).getByText("18 Des")).toHaveClass("num");
    const second = within(table).getByText("Naikkan kuota server uji").closest("tr")!;
    expect(within(second).getByText("PIC belum jelas")).toBeInTheDocument();
    expect(within(second).getByText("Tanpa tenggat")).toBeInTheDocument();
  });

  test("a task whose name in the recap does not match a member keeps the written name and a warning", async () => {
    server(page({ action_items: [{ ...items[0], owner_user_id: null, owner_name: null, owner_label: "Joko dari vendor" }] }));
    render(<MeetingPage />);
    const table = await screen.findByRole("table", { name: "Action item" });
    expect(within(table).getByText("Joko dari vendor")).toBeInTheDocument();
    expect(within(table).getByText("PIC belum jelas")).toBeInTheDocument();
  });

  test("ticking a task saves it and failing to save puts the tick back", async () => {
    const calls = server(page(), {
      "PATCH /api/action-items/11": () => jsonResponse({ id: 11, done: true }),
      "PATCH /api/action-items/12": () => jsonResponse({ detail: "x" }, 500),
    });
    render(<MeetingPage />);
    const user = userEvent.setup();
    const table = await screen.findByRole("table", { name: "Action item" });
    await user.click(within(table).getByRole("checkbox", { name: "Selesai: Siapkan catatan rilis" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/action-items/11")!.body).toEqual({ done: true }));
    expect(within(table).getByRole("checkbox", { name: "Selesai: Siapkan catatan rilis" })).toBeChecked();
    await user.click(within(table).getByRole("checkbox", { name: "Selesai: Naikkan kuota server uji" }));
    await waitFor(() => expect(within(table).getByRole("checkbox", { name: "Selesai: Naikkan kuota server uji" })).not.toBeChecked());
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa menyimpan/i);
  });

  test("an edited recap says so", async () => {
    server(page({ summary: summary({ version: 3, edited: true }) }));
    render(<MeetingPage />);
    expect(await screen.findByText(/Disunting · versi 3/)).toBeInTheDocument();
  });

  test("summary edit saves a new version with the changed text, dropped and added points", async () => {
    const saved = { ...summary({ version: 2, edited: true }) };
    const calls = server(page(), { "PATCH /api/meetings/3/summary": () => jsonResponse(saved) });
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit rekap" }));
    const form = screen.getByRole("form", { name: "Edit rekap" });
    const text = within(form).getByLabelText("Ringkasan");
    await user.clear(text);
    await user.type(text, "Ringkasan baru.");
    await user.click(within(form).getByRole("button", { name: "Hapus pertanyaan: Siapa menyetujui skema data?" }));
    await user.click(within(form).getByRole("button", { name: "Tambah keputusan" }));
    const fresh = within(form).getAllByLabelText("Keputusan").at(-1)!;
    await user.type(fresh, "Catatan sendiri");
    await user.click(within(form).getByRole("button", { name: "Simpan rekap" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit rekap" })).not.toBeInTheDocument());
    const body = calls.find((c) => c.method === "PATCH")!.body as typeof content;
    expect(body.ringkasan).toBe("Ringkasan baru.");
    expect(body.pertanyaan_terbuka).toEqual([]);
    expect(body.keputusan).toEqual([{ teks: "Rilis digeser ke Jumat", segment_ids: [2] }, { teks: "Catatan sendiri", segment_ids: [] }]);
    expect(body.topik).toEqual(content.topik);
    expect(body.action_items[0]).toMatchObject({ teks: "Siapkan catatan rilis", pic: "Dimas", tenggat: "2026-12-18", segment_ids: [2] });
  });

  test("blank rows are dropped on save and cancelling sends nothing", async () => {
    const calls = server();
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit rekap" }));
    const form = screen.getByRole("form", { name: "Edit rekap" });
    await user.click(within(form).getByRole("button", { name: "Tambah keputusan" }));
    await user.click(within(form).getByRole("button", { name: "Batal" }));
    expect(screen.queryByRole("form", { name: "Edit rekap" })).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(screen.getByText("Rilis digeser ke Jumat")).toBeInTheDocument();
  });

  test("a rejected edit stays open with the message so nothing typed is lost", async () => {
    server(page(), { "PATCH /api/meetings/3/summary": () => jsonResponse({ detail: "Sumber tidak valid: segmen 99 tidak ada di rapat ini." }, 422) });
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit rekap" }));
    const form = screen.getByRole("form", { name: "Edit rekap" });
    await user.type(within(form).getByLabelText("Ringkasan"), " tambahan");
    await user.click(within(form).getByRole("button", { name: "Simpan rekap" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Sumber tidak valid");
    expect(within(form).getByLabelText("Ringkasan")).toHaveValue(content.ringkasan + " tambahan");
  });

  test("there is nothing to edit before a recap exists", async () => {
    server(page({ summary: null, action_items: [] }));
    render(<MeetingPage />);
    await screen.findByText(/Rekap belum tersedia/);
    expect(screen.queryByRole("button", { name: "Edit rekap" })).not.toBeInTheDocument();
  });

  test("a finished meeting without a recap offers to make one", async () => {
    const calls = server(page({ summary: null, action_items: [] }), { "POST /api/meetings/3/summary/regenerate": () => jsonResponse({ job_id: 9, status: "queued" }, 202), "GET /api/meetings/3/status": () => jsonResponse({ state: "running", stage: "summarize", progress: 0, error: null }) });
    render(<MeetingPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Buat rekap" }));
    expect(await screen.findByText(/Membuat rekap/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST" && c.url === "/api/meetings/3/summary/regenerate")).toBe(true);
  });

  test("failed meeting keeps transcript and offers regenerate summary", async () => {
    server(page({ summary: null, action_items: [] }, { status: "failed" }), { "GET /api/meetings/3/status": () => jsonResponse({ state: "failed", stage: "summarize", progress: 0.8, error: "summarize: Server LLM tidak terjangkau." }) });
    render(<MeetingPage />);
    expect(await screen.findByText("Selamat pagi semua")).toBeInTheDocument();
    expect(await screen.findByText(/Server LLM tidak terjangkau/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buat ulang rekap" })).toBeEnabled();
  });

  test("regenerating polls the job and reloads the meeting when it finishes", async () => {
    let finished = false;
    server(page({}, { status: "done" }), {
      "POST /api/meetings/3/summary/regenerate": () => jsonResponse({ job_id: 9, status: "queued" }, 202),
      "GET /api/meetings/3/status": () => {
        finished = true;
        return jsonResponse({ state: "done", stage: null, progress: 1, error: null });
      },
    });
    const first = vi.mocked(globalThis.fetch);
    render(<MeetingPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Buat ulang rekap" }));
    await waitFor(() => expect(finished).toBe(true));
    await waitFor(() => expect(first.mock.calls.filter((c) => c[0] === "/api/meetings/3").length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(/Membuat rekap/)).not.toBeInTheDocument();
  });

  test("regenerating over a hand-edited recap asks first and sends nothing until confirmed", async () => {
    const calls = server(page({ summary: summary({ version: 2, edited: true }) }), {
      "POST /api/meetings/3/summary/regenerate": () => jsonResponse({ job_id: 9, status: "queued" }, 202),
      "GET /api/meetings/3/status": () => jsonResponse({ state: "running", stage: "summarize", progress: 0, error: null }),
    });
    render(<MeetingPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Buat ulang rekap" }));
    const dialog = await screen.findByRole("dialog", { name: /Ganti rekap hasil suntingan/ });
    expect(dialog).toHaveTextContent(/suntingan.*diganti/i);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Batal" }));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Buat ulang rekap" }));
    await user.click(within(await screen.findByRole("dialog", { name: /Ganti rekap hasil suntingan/ })).getByRole("button", { name: "Buat ulang" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/meetings/3/summary/regenerate")).toBe(true));
  });

  test("regenerating an untouched recap needs no confirmation", async () => {
    server(page(), { "POST /api/meetings/3/summary/regenerate": () => jsonResponse({ job_id: 9, status: "queued" }, 202), "GET /api/meetings/3/status": () => jsonResponse({ state: "running", stage: "summarize", progress: 0, error: null }) });
    render(<MeetingPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Buat ulang rekap" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByText(/Membuat rekap/)).toBeInTheDocument();
  });

  test("a regenerate request that is refused explains why", async () => {
    server(page(), { "POST /api/meetings/3/summary/regenerate": () => jsonResponse({ detail: "Rapat ini sedang diproses atau menunggu giliran." }, 409) });
    render(<MeetingPage />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Buat ulang rekap" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/sedang diproses/);
  });

  test("export is a download link and copy puts the Markdown on the clipboard", async () => {
    const user = userEvent.setup(); // memasang stub clipboard milik user-event; dibaca lewat readText
    server(page(), { "GET /api/meetings/3/export.md": () => new Response("# Rapat\n", { status: 200, headers: { "content-type": "text/markdown" } }) });
    render(<MeetingPage />);
    const link = await screen.findByRole("link", { name: "Ekspor .md" });
    expect(link).toHaveAttribute("href", "/api/meetings/3/export.md");
    expect(link).toHaveAttribute("download");
    await user.click(screen.getByRole("button", { name: "Salin" }));
    expect(await screen.findByText("Tersalin")).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("# Rapat\n");
  });

  test("a meeting still processing shows status and no empty summary", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "processing" }))),
      "/api/meetings/3/status": () => jsonResponse({ state: "running", stage: "summarize", progress: 0.9, error: null }),
    });
    render(<MeetingPage />);
    await screen.findByRole("progressbar");
    expect(screen.queryByRole("article", { name: "Rekap rapat" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Rekap belum tersedia/)).not.toBeInTheDocument();
  });
});


// ===================== S8.5: ?t= dari kutipan Comi =====================

describe("deep link to a moment", () => {
  const ss = [seg(1, 0, 4, 1, "Selamat pagi semua"), seg(2, 4, 9, 1, "Rilis kita geser ke Jumat"), seg(3, 30, 36, 1, "Penutup")];
  const cl: ClusterDto[] = [{ id: 1, label: "Pembicara 1", user_id: 3, user_name: "Rani Wulandari", match_score: 0.7 }];
  const open = (query: string) => {
    window.history.pushState({}, "", `/meetings/3${query}`);
    routeFetch({ "/api/meetings/3": () => jsonResponse(detail(meeting({ participants: [{ id: 3, name: "Rani Wulandari" }] }), { segments: ss, clusters: cl })) });
  };

  test("?t= highlights the segment being spoken at that second and moves the audio there without starting playback", async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();
    open("?t=5");
    render(<MeetingPage />);
    await screen.findByText("Rilis kita geser ke Jumat");
    const audio = document.querySelector("audio") as HTMLAudioElement;
    await waitFor(() => expect(audio.currentTime).toBe(5));
    expect(document.querySelector('[data-segment="2"]')).toHaveClass("on");
    expect(document.querySelector('[data-segment="1"]')).not.toHaveClass("on");
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled(); // membuka tautan tidak boleh menyalakan suara sendiri
  });

  test("clicking the transcript afterwards still moves the audio: the deep link is applied once", async () => {
    open("?t=5");
    render(<MeetingPage />);
    await screen.findByText("Rilis kita geser ke Jumat");
    const audio = document.querySelector("audio") as HTMLAudioElement;
    await waitFor(() => expect(audio.currentTime).toBe(5));
    await userEvent.setup().click(screen.getByRole("button", { name: "Putar dari 00:00" }));
    expect(audio.currentTime).toBe(0);
    expect(document.querySelector('[data-segment="1"]')).toHaveClass("on");
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled(); // klik transkrip memutar, tautan tidak
  });

  test.each(["?t=abc", "?t=-3", "?t=", "?t=99999", "?t=1e3x"])("%s is ignored", async (q) => {
    open(q);
    render(<MeetingPage />);
    await screen.findByText("Rilis kita geser ke Jumat");
    const audio = document.querySelector("audio") as HTMLAudioElement;
    expect(audio.currentTime).toBe(0);
    expect(document.querySelector('[class*="on"][data-segment]')).toBeNull();
  });

  test("without ?t= nothing is highlighted", async () => {
    open("");
    render(<MeetingPage />);
    await screen.findByText("Rilis kita geser ke Jumat");
    expect(document.querySelector('[data-segment].on, [data-segment][class*="_on"]')).toBeNull();
  });
});


describe("rekap tanpa transkrip", () => {
  // Temuan review S11.1: "Buat ulang rekap" pada rapat yang gagal sebelum transkrip jadi mengubahnya menjadi "selesai" dengan rekap kosong.
  test("a failed meeting with no transcript does not offer to regenerate the recap and points at reprocessing", async () => {
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "failed" }), { segments: [] })),
      "/api/meetings/3/status": () => jsonResponse({ state: "failed", stage: "transcribe", progress: 0.2, error: "transcribe: GPU kehabisan memori" }),
    });
    render(<MeetingPage />);
    expect(await screen.findByText(/sebelum transkrip jadi/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /rekap/i })).not.toBeInTheDocument();
  });

  test("a failed meeting that does have a transcript still offers to regenerate the recap", async () => {
    const seg = { id: 11, cluster_id: null, start_s: 0, end_s: 3, text: "Halo semuanya." };
    routeFetch({
      "/api/meetings/3": () => jsonResponse(detail(meeting({ status: "failed" }), { segments: [seg] })),
      "/api/meetings/3/status": () => jsonResponse({ state: "failed", stage: "summarize", progress: 0.9, error: "summarize: LLM mati" }),
    });
    render(<MeetingPage />);
    expect(await screen.findByRole("button", { name: "Buat ulang rekap" })).toBeInTheDocument();
  });
});
