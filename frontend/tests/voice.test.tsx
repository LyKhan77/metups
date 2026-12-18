import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import VoicePage from "@/app/(app)/voice/page";
import { ENROLL_SENTENCES } from "@/components/EnrollSteps";
import { setCsrfToken } from "@/lib/api";
import { jsonResponse } from "./helpers";

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = vi.fn(() => true);
  static get last() {
    return FakeRecorder.instances[FakeRecorder.instances.length - 1];
  }
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown) {
    FakeRecorder.instances.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([`suara-${FakeRecorder.instances.length}`]) });
    this.onstop?.();
  }
}

const stopTrack = vi.fn();
let getUserMedia: ReturnType<typeof vi.fn>;
const none = { enrolled: false, consent_at: null, sample_count: 0 };
const enrolled = { enrolled: true, consent_at: "2026-12-10T03:00:00Z", sample_count: 3 };

function secure(value: boolean) {
  Object.defineProperty(window, "isSecureContext", { configurable: true, value });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: value ? { getUserMedia } : undefined });
}

beforeEach(() => {
  FakeRecorder.instances = [];
  stopTrack.mockClear();
  getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  secure(true);
  setCsrfToken("tok");
});
afterEach(() => vi.unstubAllGlobals());

// Rekaman kurang dari 1,5 detik dibuang, jadi seluruh berkas memakai jam palsu yang tetap berjalan.
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

function routes(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => handler(String(input), init ?? {}));
}

const consent = () => screen.getByRole("checkbox", { name: /saya setuju/i });
const save = () => screen.getByRole("button", { name: "Simpan voice print" });
const ready = () => screen.findByRole("button", { name: "Simpan voice print" }); // muncul setelah status dimuat
const remove = () => screen.getByRole("button", { name: /hapus voice print/i });

async function recordSentence(user: ReturnType<typeof userEvent.setup>, n: number) {
  await user.click(screen.getByRole("button", { name: new RegExp(`rekam kalimat ${n}`, "i") }));
  await screen.findByText("Merekam");
  await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
  await user.click(await screen.findByRole("button", { name: /selesai kalimat ini/i }));
}

type Status = { enrolled: boolean; consent_at: string | null; sample_count: number };

async function renderPage(status: Status = none) {
  routes((url) => (url === "/api/voice" ? jsonResponse(status) : jsonResponse({}, 404)));
  render(<VoicePage />);
  await ready();
}

test("the three enrolment sentences are fixed and in Indonesian", () => {
  expect(ENROLL_SENTENCES).toHaveLength(3);
  expect(ENROLL_SENTENCES[0]).toMatch(/Selamat pagi/);
});

test("consent text states biometric, server-only and deletable", async () => {
  await renderPage();
  expect(screen.getByText(/biometrik/i)).toBeInTheDocument();
  expect(screen.getByText(/hanya di server ini/i)).toBeInTheDocument();
  expect(screen.getByText(/tidak dikirim ke model ai/i)).toBeInTheDocument();
  expect(screen.getByText(/hapus kapan saja/i)).toBeInTheDocument();
});

test("save is disabled until consent and three samples", async () => {
  await renderPage();
  const user = userEvent.setup();
  expect(save()).toBeDisabled();
  await recordSentence(user, 1);
  await recordSentence(user, 2);
  await recordSentence(user, 3);
  expect(save()).toBeDisabled(); // belum setuju
  await user.click(consent());
  expect(save()).toBeEnabled();
});

test("consent alone is not enough", async () => {
  await renderPage();
  const user = userEvent.setup();
  await user.click(consent());
  await recordSentence(user, 1);
  expect(save()).toBeDisabled();
});

test("recording a sentence marks the step done and moves the progress", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await renderPage();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    expect(await screen.findByText("Merekam")).toBeInTheDocument();
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(screen.getByText("00:04")).toHaveClass("num");
    await user.click(screen.getByRole("button", { name: /selesai kalimat ini/i }));
    expect(screen.getByRole("progressbar", { name: "Kalimat terekam" })).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByText("1 dari 3 kalimat terekam")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /rekam ulang kalimat 1/i })).toBeInTheDocument();
    expect(stopTrack).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("a recording that is far too short is discarded with an explanation", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await renderPage();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    await screen.findByText("Merekam");
    await user.click(screen.getByRole("button", { name: /selesai kalimat ini/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/terlalu pendek/i);
    expect(screen.getByText("0 dari 3 kalimat terekam")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("only one sentence can be recorded at a time", async () => {
  await renderPage();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
  await screen.findByText("Merekam");
  expect(screen.getByRole("button", { name: /rekam kalimat 2/i })).toBeDisabled();
});

test("a sentence stops by itself after 20 seconds", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await renderPage();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    await screen.findByText("Merekam");
    await act(async () => void (await vi.advanceTimersByTimeAsync(21_000)));
    expect(screen.getByText("1 dari 3 kalimat terekam")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("re-record replaces the sample, not appends", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await renderPage();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const rec = async (label: RegExp, ms = 3000) => {
      await user.click(screen.getByRole("button", { name: label }));
      await screen.findByText("Merekam");
      await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
      await user.click(screen.getByRole("button", { name: /selesai kalimat ini/i }));
    };
    await rec(/rekam kalimat 1/i);
    await rec(/rekam ulang kalimat 1/i);
    expect(screen.getByText("1 dari 3 kalimat terekam")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

async function fillAll(user: ReturnType<typeof userEvent.setup>) {
  for (const n of [1, 2, 3]) {
    await user.click(screen.getByRole("button", { name: new RegExp(`rekam kalimat ${n}`, "i") }));
    await screen.findByText("Merekam");
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    await user.click(screen.getByRole("button", { name: /selesai kalimat ini/i }));
  }
}

describe("saving", () => {
  test("posts consent and exactly three files as multipart, then shows the saved state", async () => {
    const spy = routes((url, init) => {
      if (url === "/api/voice" && init.method === "GET") return jsonResponse(none);
      if (url === "/api/voice/samples") return jsonResponse(enrolled, 201);
      return jsonResponse({}, 404);
    });
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await fillAll(user);
    await user.click(consent());
    await user.click(save());
    const call = spy.mock.calls.find((c) => c[0] === "/api/voice/samples")!;
    const init = call[1] as RequestInit;
    const form = init.body as FormData;
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("X-CSRF-Token")).toBe("tok");
    expect(form.get("consent")).toBe("true");
    expect(form.getAll("files")).toHaveLength(3);
    expect(await screen.findByText("Tersimpan")).toBeInTheDocument();
    expect(remove()).toBeEnabled();
  });

  test("a server rejection is shown and the recorded samples are kept for another try", async () => {
    routes((url, init) => {
      if (url === "/api/voice" && init.method === "GET") return jsonResponse(none);
      return jsonResponse({ detail: "Contoh suara tidak bisa dipakai (tanpa suara). Rekam ulang di tempat yang lebih tenang." }, 422);
    });
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await fillAll(user);
    await user.click(consent());
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa dipakai/);
    expect(screen.getByText("3 dari 3 kalimat terekam")).toBeInTheDocument();
    expect(save()).toBeEnabled();
  });

  test("when the recogniser is not available yet the server's explanation is shown", async () => {
    routes((url, init) => {
      if (url === "/api/voice" && init.method === "GET") return jsonResponse(none);
      return jsonResponse({ detail: "Penyedia ASR dan diarization nyata belum tersedia." }, 503);
    });
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await fillAll(user);
    await user.click(consent());
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent(/belum tersedia/);
  });
});

describe("delete", () => {
  test("delete button is disabled when no voice print exists", async () => {
    await renderPage(none);
    expect(remove()).toBeDisabled();
  });

  test("delete asks for confirmation and calls DELETE only after confirm", async () => {
    const spy = routes((url, init) => {
      if (url === "/api/voice" && init.method === "GET") return jsonResponse(enrolled);
      if (url === "/api/voice" && init.method === "DELETE") return jsonResponse(null, 204);
      return jsonResponse({}, 404);
    });
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup();
    await user.click(remove());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/hapus voice print/i)).toBeInTheDocument();
    expect(spy.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "DELETE")).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Ya, hapus" }));
    await waitFor(() => expect(spy.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "DELETE")).toBe(true));
    expect(await screen.findByText("Belum terdaftar")).toBeInTheDocument();
    expect(remove()).toBeDisabled();
  });

  test("cancelling the confirmation does nothing", async () => {
    const spy = routes((url) => (url === "/api/voice" ? jsonResponse(enrolled) : jsonResponse({}, 404)));
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup();
    await user.click(remove());
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Batal" }));
    expect(spy.mock.calls.every((c) => (c[1] as RequestInit | undefined)?.method !== "DELETE")).toBe(true);
    expect(screen.getByText("Tersimpan")).toBeInTheDocument();
  });

  test("a failed delete is reported and the voice print stays", async () => {
    routes((url, init) => {
      if (url === "/api/voice" && init.method === "GET") return jsonResponse(enrolled);
      return jsonResponse({ detail: "x" }, 500);
    });
    render(<VoicePage />);
    await ready();
    const user = userEvent.setup();
    await user.click(remove());
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Ya, hapus" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa menghapus/i);
    expect(screen.getByText("Tersimpan")).toBeInTheDocument();
  });
});

describe("saved voice print", () => {
  test("shows when it was saved and that re-recording replaces it", async () => {
    await renderPage(enrolled);
    expect(screen.getByText("Tersimpan")).toBeInTheDocument();
    expect(screen.getByText(/10 Des 2026/)).toBeInTheDocument();
    expect(screen.getByText(/menggantikan/i)).toBeInTheDocument();
  });
});

describe("microphone problems", () => {
  test("mic denied shows an actionable message", async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    await renderPage();
    await userEvent.setup().click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/izin mikrofon/i);
    expect(screen.getByRole("button", { name: /rekam kalimat 1/i })).toBeEnabled();
  });

  test("no microphone shows its own message", async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "NotFoundError" }));
    await renderPage();
    await userEvent.setup().click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak ada mikrofon/i);
  });

  test("an insecure context explains HTTPS and disables recording", async () => {
    secure(false);
    await renderPage();
    expect(screen.getByText(/https/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /rekam kalimat 1/i })).toBeDisabled();
  });

  test("leaving the page releases the microphone", async () => {
    routes((url) => (url === "/api/voice" ? jsonResponse(none) : jsonResponse({}, 404)));
    const { unmount } = render(<VoicePage />);
    await ready();
    await userEvent.setup().click(screen.getByRole("button", { name: /rekam kalimat 1/i }));
    await screen.findByText("Merekam");
    unmount();
    expect(stopTrack).toHaveBeenCalled();
  });
});

test("the status could not be loaded: a retryable message instead of a blank page", async () => {
  routes(() => jsonResponse({ detail: "x" }, 500));
  render(<VoicePage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa memuat/i);
});
