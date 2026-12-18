import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Recorder from "@/components/Recorder";
import { setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = vi.fn(() => true);
  static get last() {
    return FakeRecorder.instances[FakeRecorder.instances.length - 1];
  }
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType: string;
  timeslice?: number;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  finalChunk = new Blob(["akhir"]);
  constructor(
    public stream: unknown,
    opts?: { mimeType?: string },
  ) {
    this.mimeType = opts?.mimeType ?? "audio/webm";
    FakeRecorder.instances.push(this);
  }
  start(timeslice?: number) {
    this.state = "recording";
    this.timeslice = timeslice;
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: this.finalChunk });
    this.onstop?.();
  }
  emit(text: string) {
    this.ondataavailable?.({ data: new Blob([text]) });
  }
}

const stopTrack = vi.fn();
const fakeStream = { getTracks: () => [{ stop: stopTrack }] };
let getUserMedia: ReturnType<typeof vi.fn>;

function setSecure(value: boolean) {
  Object.defineProperty(window, "isSecureContext", { configurable: true, value });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: value ? { getUserMedia } : undefined });
}

beforeEach(() => {
  FakeRecorder.instances = [];
  stopTrack.mockClear();
  getUserMedia = vi.fn().mockResolvedValue(fakeStream);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  setCsrfToken("tok");
  setSecure(true);
});
afterEach(() => vi.unstubAllGlobals());

const consent = () => screen.getByRole("checkbox", { name: /sudah diberi tahu/i });
const startButton = () => screen.getByRole("button", { name: /mulai merekam/i });

async function startRecording() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(consent());
  await user.click(startButton());
  await screen.findByText("Merekam");
  return user;
}

function routes(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => handler(String(input), init ?? {}));
}
const ok = () => jsonResponse(null, 204);

test("start is disabled until consent is checked", async () => {
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  expect(startButton()).toBeDisabled();
  await userEvent.setup().click(consent());
  expect(startButton()).toBeEnabled();
});

test("insecure context explains the HTTPS requirement and blocks recording", () => {
  setSecure(false);
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  expect(screen.getByText(/https/i)).toBeInTheDocument();
  expect(startButton()).toBeDisabled();
});

test("a browser without MediaRecorder says so", () => {
  vi.stubGlobal("MediaRecorder", undefined);
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  expect(screen.getByText(/tidak mendukung perekaman/i)).toBeInTheDocument();
  expect(startButton()).toBeDisabled();
});

test("mic permission denied shows an actionable message and allows another try", async () => {
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotAllowedError" }));
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  const user = userEvent.setup();
  await user.click(consent());
  await user.click(startButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(/izin mikrofon/i);
  expect(startButton()).toBeEnabled();
});

test("while the browser waits for the user's permission the UI says what is happening", async () => {
  getUserMedia.mockReturnValueOnce(new Promise(() => {}));
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  const user = userEvent.setup();
  await user.click(consent());
  await user.click(startButton());
  expect(screen.getByRole("status")).toHaveTextContent(/menunggu izin mikrofon/i);
  expect(startButton()).toBeDisabled();
});

test("no microphone shows its own message", async () => {
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotFoundError" }));
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  const user = userEvent.setup();
  await user.click(consent());
  await user.click(startButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(/tidak ada mikrofon/i);
});

test("an unknown capture error still gives a usable message", async () => {
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotReadableError" }));
  render(<Recorder meetingId={3} onFinished={() => {}} />);
  const user = userEvent.setup();
  await user.click(consent());
  await user.click(startButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(/mikrofon/i);
});

describe("while recording", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  test("records in ~10 second slices and shows a running timer", async () => {
    routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    await startRecording();
    expect(FakeRecorder.last.timeslice).toBe(10000);
    const timer = screen.getByRole("timer", { name: "Durasi rekaman" });
    expect(timer).toHaveTextContent("00:00:00");
    expect(timer).toHaveClass("num");
    await act(async () => void (await vi.advanceTimersByTimeAsync(75_000)));
    expect(timer).toHaveTextContent("00:01:15");
  });

  test("a continued recording numbers its chunks after the ones the server already holds", async () => {
    const spy = routes(() => ok());
    render(<Recorder meetingId={3} startAt={7} onFinished={() => {}} />);
    await startRecording();
    act(() => FakeRecorder.last.emit("satu"));
    act(() => FakeRecorder.last.emit("dua"));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls.map((c) => c[0])).toEqual(["/api/meetings/3/chunks/7", "/api/meetings/3/chunks/8"]);
  });

  test("each slice is uploaded as its own numbered chunk with the csrf header", async () => {
    const spy = routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    await startRecording();
    act(() => FakeRecorder.last.emit("satu"));
    act(() => FakeRecorder.last.emit("dua"));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls.map((c) => c[0])).toEqual(["/api/meetings/3/chunks/0", "/api/meetings/3/chunks/1"]);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("X-CSRF-Token")).toBe("tok");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/octet-stream");
  });

  test("empty slices are not uploaded", async () => {
    const spy = routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    await startRecording();
    act(() => FakeRecorder.last.ondataavailable?.({ data: new Blob([]) }));
    await vi.advanceTimersByTimeAsync(50);
    expect(spy).not.toHaveBeenCalled();
  });

  test("pause freezes the timer and resume continues it", async () => {
    routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    const user = await startRecording();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    await user.click(screen.getByRole("button", { name: "Jeda rekaman" }));
    expect(FakeRecorder.last.state).toBe("paused");
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(screen.getByRole("timer")).toHaveTextContent("00:00:05");
    await user.click(screen.getByRole("button", { name: "Lanjutkan rekaman" }));
    expect(FakeRecorder.last.state).toBe("recording");
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)));
    expect(screen.getByRole("timer")).toHaveTextContent("00:00:09");
  });

  test("closing the tab is warned about while recording and the warning is removed afterwards", async () => {
    routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    const user = await startRecording();
    const during = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);
    await user.click(screen.getByRole("button", { name: /selesai & proses/i }));
    await waitFor(() => expect(screen.queryByRole("timer")).not.toBeInTheDocument());
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  test("no warning is registered before recording starts", () => {
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  test("finishing flushes the last slice and calls finish only after every chunk is sent", async () => {
    const calls: string[] = [];
    let releaseChunk!: () => void;
    routes(async (url) => {
      calls.push(url);
      if (url.endsWith("/chunks/1")) await new Promise<void>((res) => (releaseChunk = res));
      return url.endsWith("/finish") ? jsonResponse({ meeting_id: 3, job_id: 1, status: "queued" }, 202) : ok();
    });
    const onFinished = vi.fn();
    render(<Recorder meetingId={3} onFinished={onFinished} />);
    const user = await startRecording();
    act(() => FakeRecorder.last.emit("satu"));
    await user.click(screen.getByRole("button", { name: /selesai & proses/i }));
    await waitFor(() => expect(calls).toContain("/api/meetings/3/chunks/1"));
    expect(calls).not.toContain("/api/meetings/3/finish");
    expect(onFinished).not.toHaveBeenCalled();
    releaseChunk();
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith(3));
    expect(calls.at(-1)).toBe("/api/meetings/3/finish");
    expect(stopTrack).toHaveBeenCalled();
  });

  test("a flaky network is retried and recording still finishes", async () => {
    let failures = 0;
    routes(async (url) => {
      if (url.includes("/chunks/") && failures++ < 2) throw new TypeError("Failed to fetch");
      return url.endsWith("/finish") ? jsonResponse({ meeting_id: 3, job_id: 1, status: "queued" }, 202) : ok();
    });
    const onFinished = vi.fn();
    render(<Recorder meetingId={3} onFinished={onFinished} />);
    const user = await startRecording();
    await user.click(screen.getByRole("button", { name: /selesai & proses/i }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith(3));
  });

  test("chunks that cannot be uploaded keep the recording and offer a retry instead of finishing", async () => {
    let online = false;
    const spy = routes(async (url) => {
      if (!online && url.includes("/chunks/")) throw new TypeError("Failed to fetch");
      return url.endsWith("/finish") ? jsonResponse({ meeting_id: 3, job_id: 1, status: "queued" }, 202) : ok();
    });
    const onFinished = vi.fn();
    render(<Recorder meetingId={3} onFinished={onFinished} />);
    const user = await startRecording();
    await user.click(screen.getByRole("button", { name: /selesai & proses/i }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(await screen.findByRole("alert")).toHaveTextContent(/belum terkirim/i);
    expect(spy.mock.calls.some((c) => String(c[0]).endsWith("/finish"))).toBe(false);
    online = true;
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith(3));
  });

  test("the server rejecting the recording on finish is explained and offers a retry", async () => {
    routes(async (url) => (url.endsWith("/finish") ? jsonResponse({ detail: "Audio kosong: tidak ada suara yang bisa diproses." }, 422) : ok()));
    const onFinished = vi.fn();
    render(<Recorder meetingId={3} onFinished={onFinished} />);
    const user = await startRecording();
    await user.click(screen.getByRole("button", { name: /selesai & proses/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Audio kosong");
    expect(onFinished).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeInTheDocument();
  });

  test("leaving the page stops the microphone", async () => {
    routes(() => ok());
    const { unmount } = render(<Recorder meetingId={3} onFinished={() => {}} />);
    await startRecording();
    unmount();
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeRecorder.last.state).toBe("inactive");
  });

  test("a recording preferring webm/opus falls back to the default container when unsupported", async () => {
    FakeRecorder.isTypeSupported.mockReturnValue(false);
    routes(() => ok());
    render(<Recorder meetingId={3} onFinished={() => {}} />);
    await startRecording();
    expect(FakeRecorder.last.mimeType).toBe("audio/webm"); // bawaan fake: konstruktor tanpa mimeType
    FakeRecorder.isTypeSupported.mockReturnValue(true);
  });
});
