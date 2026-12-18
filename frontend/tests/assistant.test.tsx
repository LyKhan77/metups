import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import AssistantPage from "@/app/(app)/assistant/page";
import ChatThread, { type ChatItem } from "@/components/ChatThread";
import SourcesRail from "@/components/SourcesRail";
import { setCsrfToken } from "@/lib/api";
import { goto } from "@/lib/navigation";
import type { CitationDto } from "@/lib/types";
import { cssOf, jsonResponse } from "./helpers";

vi.mock("@/lib/navigation", () => ({ goto: vi.fn() }));

const enc = new TextEncoder();
const wire = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function live() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
  return {
    response: new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
    push: (event: string, data: unknown = {}) => ctl.enqueue(enc.encode(wire(event, data))),
    close: () => ctl.close(),
  };
}
const finished = (events: [string, unknown][]) => new Response(enc.encode(events.map(([e, d]) => wire(e, d)).join("")), { status: 200, headers: { "content-type": "text/event-stream" } });

const cite = (over: Partial<CitationDto> = {}): CitationDto => ({
  segment_id: 11,
  meeting_id: 12,
  meeting_title: "Sprint Planning Tim Produk",
  meeting_started_at: "2026-12-14T02:30:00+00:00",
  start_s: 1902,
  speaker: "Dimas Pratama",
  user_id: 2,
  text: "Rilis onboarding digeser ke 21 Des.",
  ...over,
});

type Call = { method: string; url: string; body: unknown; signal?: AbortSignal | null };
type Server = { calls: Call[]; posts: () => Call[] };

function serve(opts: { sessions?: { id: number; title: string; created_at: string }[]; detail?: Record<number, unknown>; post?: (c: Call) => Response | Promise<Response>; createFails?: boolean } = {}): Server {
  const calls: Call[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const call = { method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null, signal: init?.signal };
    calls.push(call);
    if (method === "GET" && url === "/api/chat/sessions") return jsonResponse(opts.sessions ?? []);
    const detail = url.match(/^\/api\/chat\/sessions\/(\d+)$/);
    if (method === "GET" && detail) return jsonResponse(opts.detail?.[Number(detail[1])] ?? { detail: "x" }, opts.detail?.[Number(detail[1])] ? 200 : 404);
    if (method === "POST" && url === "/api/chat/sessions") return opts.createFails ? jsonResponse({ detail: "x" }, 500) : jsonResponse({ id: 100, title: "Percakapan baru", created_at: "2026-12-15T03:00:00Z" }, 201);
    if (method === "POST" && /\/messages$/.test(url)) return opts.post ? opts.post(call) : finished([["thinking", {}], ["done", { message_id: 1 }]]);
    throw new Error(`fetch tak terduga: ${method} ${url}`);
  });
  return { calls, posts: () => calls.filter((c) => c.method === "POST" && c.url.endsWith("/messages")) };
}

const comiState = () => document.querySelector("[data-state]")!.getAttribute("data-state");
const composer = () => screen.getByRole("textbox", { name: "Pertanyaan untuk Comi" });
const send = () => screen.getByRole("button", { name: "Kirim" });

beforeEach(() => {
  setCsrfToken("tok");
  vi.mocked(goto).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  setCsrfToken(null);
});

async function ready() {
  render(<AssistantPage />);
  await screen.findByRole("textbox", { name: "Pertanyaan untuk Comi" });
}

async function ask(text: string, user = userEvent.setup()) {
  await user.type(composer(), text);
  await user.click(send());
  return user;
}

// --- layar dan riwayat ---------------------------------------------------------------------------

describe("screen", () => {
  test("a first visit shows Comi idle, the intro, suggestions and the privacy note", async () => {
    serve();
    await ready();
    expect(screen.getByRole("heading", { level: 1, name: "Comi" })).toBeInTheDocument();
    expect(comiState()).toBe("idle");
    expect(screen.getByRole("status")).toHaveTextContent("siap membantu");
    expect(screen.getByText(/jawabanku selalu dengan sumbernya/i)).toBeInTheDocument();
    expect(screen.getByText("Hanya dari rapat yang kamu hadiri")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Tugasku minggu ini|Apa yang diputuskan|Siapa yang bicara/ })).toHaveLength(3);
  });

  test("it reopens the latest conversation with its citations and sources", async () => {
    serve({
      sessions: [{ id: 7, title: "Rilis", created_at: "2026-12-15T01:00:00Z" }, { id: 3, title: "Lama", created_at: "2026-12-10T01:00:00Z" }],
      detail: {
        7: {
          id: 7,
          title: "Rilis",
          created_at: "2026-12-15T01:00:00Z",
          messages: [
            { id: 1, role: "user", content: "Kapan rilis?", citations: null, created_at: "2026-12-15T01:00:00Z" },
            { id: 2, role: "assistant", content: "Digeser ke 21 Des [S11].", citations: [cite()], created_at: "2026-12-15T01:00:05Z" },
          ],
        },
      },
    });
    await ready();
    expect(await screen.findByText("Kapan rilis?")).toBeInTheDocument();
    expect(screen.getByText(/Digeser ke 21 Des/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "31:42 · Dimas" })).toHaveAttribute("href", "/meetings/12?t=1902");
    const rail = screen.getByRole("complementary", { name: "Sumber jawaban" });
    expect(within(rail).getByRole("link", { name: /Sprint Planning Tim Produk/ })).toHaveAttribute("href", "/meetings/12");
    expect(within(rail).getByText(/Sen, 14 Des · 1 kutipan/)).toBeInTheDocument();
    expect(composer()).toBeEnabled();
  });

  test("a history that cannot be loaded says so and can be retried", async () => {
    let attempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => (++attempts === 1 ? jsonResponse({ detail: "x" }, 500) : jsonResponse([])));
    render(<AssistantPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa memuat percakapan/i);
    await userEvent.setup().click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("textbox", { name: "Pertanyaan untuk Comi" })).toBeInTheDocument();
  });

  test("the sources rail explains itself while there is nothing to cite", async () => {
    serve();
    await ready();
    expect(within(screen.getByRole("complementary", { name: "Sumber jawaban" })).getByText(/akan muncul di sini/i)).toBeInTheDocument();
  });

  test("a new conversation clears the thread and the next question opens a fresh session", async () => {
    const server = serve({
      sessions: [{ id: 7, title: "Rilis", created_at: "2026-12-15T01:00:00Z" }],
      detail: { 7: { id: 7, title: "Rilis", created_at: "x", messages: [{ id: 1, role: "user", content: "Kapan rilis?", citations: null, created_at: "x" }] } },
    });
    await ready();
    const user = userEvent.setup();
    await screen.findByText("Kapan rilis?");
    await user.click(screen.getByRole("button", { name: "Percakapan baru" }));
    expect(screen.queryByText("Kapan rilis?")).not.toBeInTheDocument();
    await ask("Halo", user);
    await waitFor(() => expect(server.posts()).toHaveLength(1));
    expect(server.posts()[0].url).toBe("/api/chat/sessions/100/messages");
  });
});

// --- mengetik, mengirim, status Comi -------------------------------------------------------------

describe("typing and sending", () => {
  test("typing sets Comi to listening, blur returns idle", async () => {
    serve();
    await ready();
    const user = userEvent.setup();
    await user.type(composer(), "Ha");
    expect(comiState()).toBe("listening");
    expect(screen.getByRole("status")).toHaveTextContent("mendengarkan");
    await user.tab();
    expect(comiState()).toBe("idle");
  });

  test("emptying the box returns Comi to idle", async () => {
    serve();
    await ready();
    const user = userEvent.setup();
    await user.type(composer(), "H");
    await user.clear(composer());
    expect(comiState()).toBe("idle");
  });

  test("full answer drives states thinking -> speaking -> idle", async () => {
    const stream = live();
    const server = serve({ post: () => stream.response });
    await ready();
    await ask("Apa soal rilis?");
    await waitFor(() => expect(server.posts()).toHaveLength(1));
    expect(server.posts()[0]).toMatchObject({ url: "/api/chat/sessions/100/messages", body: { content: "Apa soal rilis?" } });

    act(() => stream.push("thinking"));
    await waitFor(() => expect(comiState()).toBe("thinking"));
    act(() => stream.push("tool", { name: "search_transcript", arguments: { query: "rilis" } }));
    expect(comiState()).toBe("thinking");
    act(() => stream.push("delta", { text: "Rilis digeser " }));
    await waitFor(() => expect(comiState()).toBe("speaking"));
    expect(screen.getByText(/Rilis digeser/)).toBeInTheDocument();
    act(() => stream.push("delta", { text: "ke 21 Des [S11]." }));
    act(() => stream.push("citations", { items: [cite()] }));
    expect(await screen.findByRole("link", { name: "31:42 · Dimas" })).toBeInTheDocument();
    act(() => {
      stream.push("done", { message_id: 5 });
      stream.close();
    });
    await waitFor(() => expect(comiState()).toBe("idle"));
    expect(screen.getByText("Apa soal rilis?")).toBeInTheDocument();
    expect(composer()).toBeEnabled();
    expect(composer()).toHaveValue("");
  });

  test("the composer is locked while Comi answers and the caret shows only then", async () => {
    const stream = live();
    serve({ post: () => stream.response });
    await ready();
    await ask("Halo");
    act(() => stream.push("delta", { text: "Hai" }));
    await screen.findByText("Hai");
    expect(composer()).toBeDisabled();
    expect(send()).toBeDisabled();
    expect(document.querySelector("[data-caret]")).not.toBeNull();
    act(() => {
      stream.push("done", { message_id: 1 });
      stream.close();
    });
    await waitFor(() => expect(composer()).toBeEnabled());
    expect(document.querySelector("[data-caret]")).toBeNull();
  });

  test("double submit while streaming is ignored", async () => {
    const stream = live();
    const server = serve({ post: () => stream.response });
    await ready();
    const user = userEvent.setup();
    await user.type(composer(), "Halo");
    await user.keyboard("{Enter}{Enter}");
    await user.click(send());
    await waitFor(() => expect(server.posts()).toHaveLength(1));
    act(() => stream.close());
  });

  test("Enter sends and Shift+Enter makes a new line", async () => {
    const server = serve();
    await ready();
    const user = userEvent.setup();
    await user.type(composer(), "baris satu{Shift>}{Enter}{/Shift}baris dua");
    expect(composer()).toHaveValue("baris satu\nbaris dua");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(server.posts()).toHaveLength(1));
    expect(server.posts()[0].body).toEqual({ content: "baris satu\nbaris dua" });
  });

  test("Enter while an input method is composing does not send", async () => {
    const server = serve();
    await ready();
    const user = userEvent.setup();
    await user.type(composer(), "你好");
    const ta = composer();
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(server.posts()).toHaveLength(0);
  });

  test("blank questions are not sent", async () => {
    const server = serve();
    await ready();
    const user = userEvent.setup();
    expect(send()).toBeDisabled();
    await user.type(composer(), "   ");
    expect(send()).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(server.posts()).toHaveLength(0);
  });

  test("a session is created once and reused for the next question", async () => {
    const server = serve();
    await ready();
    const user = await ask("Satu");
    await waitFor(() => expect(composer()).toBeEnabled());
    await ask("Dua", user);
    await waitFor(() => expect(server.posts()).toHaveLength(2));
    expect(server.calls.filter((c) => c.method === "POST" && c.url === "/api/chat/sessions")).toHaveLength(1);
    expect(server.posts().map((p) => p.url)).toEqual(["/api/chat/sessions/100/messages", "/api/chat/sessions/100/messages"]);
  });

  test("suggestions fill the box without sending", async () => {
    const server = serve();
    await ready();
    await userEvent.setup().click(screen.getByRole("button", { name: "Tugasku minggu ini" }));
    expect(composer()).toHaveValue("Tugasku minggu ini");
    expect(server.posts()).toHaveLength(0);
  });

  test("?q= prefills the composer without auto-sending", async () => {
    window.history.pushState({}, "", "/assistant?q=Apa%20hasil%20rapat%20kemarin%3F");
    const server = serve();
    await ready();
    await waitFor(() => expect(composer()).toHaveValue("Apa hasil rapat kemarin?"));
    expect(server.posts()).toHaveLength(0);
  });
});

// --- jawaban jujur dan galat -------------------------------------------------------------------------

describe("honest endings", () => {
  test("notfound event shows the honest message and the notfound state, then calms down", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({ post: () => finished([["thinking", {}], ["tool", { name: "list_meetings" }], ["notfound", { message: "Tidak ada rapat pada Minggu, 13-12-2026." }], ["done", { message_id: 9 }]]) });
    await ready();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await ask("Rapat hari Minggu?", user);
    expect(await screen.findByText("Tidak ada rapat pada Minggu, 13-12-2026.")).toBeInTheDocument();
    await waitFor(() => expect(composer()).toBeEnabled());
    expect(comiState()).toBe("notfound");
    expect(screen.getByRole("status")).toHaveTextContent("tidak menemukan datanya");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // bukan layar galat
    act(() => vi.advanceTimersByTime(3500));
    expect(comiState()).toBe("idle");
  });

  test("a new question cancels the pending calm-down so it cannot cut the next answer short", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const second = live();
    let n = 0;
    serve({ post: () => (++n === 1 ? finished([["notfound", { message: "Tidak ada." }], ["done", { message_id: 1 }]]) : second.response) });
    await ready();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await ask("Satu", user);
    await waitFor(() => expect(composer()).toBeEnabled());
    await ask("Dua", user);
    act(() => second.push("delta", { text: "Jawaban" }));
    await waitFor(() => expect(comiState()).toBe("speaking"));
    act(() => vi.advanceTimersByTime(3500));
    expect(comiState()).toBe("speaking");
    act(() => second.close());
  });

  test("error event shows a plain-language message, no stack trace, and gives the question back", async () => {
    serve({ post: () => finished([["thinking", {}], ["error", { code: "llm_unavailable", message: "Comi sedang tidak bisa dihubungi. Coba lagi sebentar lagi." }]]) });
    await ready();
    await ask("Halo?");
    expect(await screen.findByRole("alert")).toHaveTextContent("Comi sedang tidak bisa dihubungi. Coba lagi sebentar lagi.");
    expect(document.body.textContent).not.toMatch(/Traceback|undefined|\[object/);
    await waitFor(() => expect(composer()).toBeEnabled());
    expect(composer()).toHaveValue("Halo?"); // pertanyaan tak hilang
    expect(comiState()).toBe("idle");
  });

  test("stream cut mid-answer marks message incomplete and re-enables composer", async () => {
    const stream = live();
    serve({ post: () => stream.response });
    await ready();
    await ask("Halo");
    act(() => {
      stream.push("thinking");
      stream.push("delta", { text: "Rilis digeser ke" });
      stream.close(); // putus tanpa `done`
    });
    expect(await screen.findByText(/jawaban terputus/i)).toBeInTheDocument();
    expect(screen.getByText(/Rilis digeser ke/)).toBeInTheDocument();
    expect(composer()).toBeEnabled();
    expect(comiState()).toBe("idle");
    await waitFor(() => expect(composer()).toHaveValue("Halo"));
  });

  test("a network failure is reported plainly and keeps the draft", async () => {
    serve({ post: () => Promise.reject(new TypeError("Failed to fetch")) });
    await ready();
    await ask("Halo");
    expect(await screen.findByRole("alert")).toHaveTextContent(/tidak bisa menghubungi server/i);
    expect(composer()).toHaveValue("Halo");
    expect(sessionStorage.getItem("draft:assistant")).toBe("Halo");
  });

  test("401 during send keeps the draft and returns after login", async () => {
    serve({ post: () => jsonResponse({ detail: "Belum masuk." }, 401) });
    let draftWhenLeaving: string | null = "belum dibaca";
    vi.mocked(goto).mockImplementation(() => void (draftWhenLeaving = sessionStorage.getItem("draft:assistant"))); // goto memuat ulang halaman: kode sesudahnya tak sempat jalan
    await ready();
    await ask("pertanyaan saya");
    await waitFor(() => expect(goto).toHaveBeenCalledWith("/login"));
    expect(draftWhenLeaving).toBe("pertanyaan saya");
    expect(sessionStorage.getItem("draft:assistant")).toBe("pertanyaan saya");
    expect(sessionStorage.getItem("returnTo")).not.toBeNull(); // kembali ke halaman ini setelah masuk
  });

  test("a draft survives a reload", async () => {
    sessionStorage.setItem("draft:assistant", "pertanyaan lama");
    serve();
    await ready();
    expect(composer()).toHaveValue("pertanyaan lama");
  });

  test("the draft is cleared once the server has accepted the question", async () => {
    serve();
    await ready();
    await ask("Halo");
    await waitFor(() => expect(sessionStorage.getItem("draft:assistant")).toBeNull());
  });

  test("a session that cannot be created is reported and nothing is sent", async () => {
    const server = serve({ createFails: true });
    await ready();
    await ask("Halo");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(server.posts()).toHaveLength(0);
    expect(composer()).toHaveValue("Halo");
  });

  test("leaving the page aborts the stream", async () => {
    const stream = live();
    const server = serve({ post: () => stream.response });
    render(<AssistantPage />);
    await screen.findByRole("textbox", { name: "Pertanyaan untuk Comi" });
    await ask("Halo");
    await waitFor(() => expect(server.posts()).toHaveLength(1));
    const signal = server.posts()[0].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    cleanup();
    expect(signal.aborted).toBe(true);
  });
});

// --- ChatThread -------------------------------------------------------------------------------------------

describe("ChatThread", () => {
  const item = (over: Partial<ChatItem> = {}): ChatItem => ({ key: "a", role: "assistant", content: "", citations: [], status: "done", ...over });

  test("citation chip links to meeting with timestamp", () => {
    render(<ChatThread items={[item({ content: "Digeser [S11].", citations: [cite()] })]} />);
    expect(screen.getByRole("link", { name: "31:42 · Dimas" })).toHaveAttribute("href", "/meetings/12?t=1902");
  });

  test("a grouped marker becomes one chip per segment", () => {
    render(<ChatThread items={[item({ content: "Dua hal [S11, S12].", citations: [cite(), cite({ segment_id: 12, start_s: 5, speaker: "Rani Wulandari", user_id: 1 })] })]} />);
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "00:05 · Rani" })).toBeInTheDocument();
  });

  test("a marker with no matching citation is never shown as raw text", () => {
    render(<ChatThread items={[item({ content: "Klaim [S999] dan [S11].", citations: [cite()], status: "done" })]} />);
    expect(document.body.textContent).not.toMatch(/\[S\d+/);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  test("markers wait for the citations event while streaming without leaking raw ids", () => {
    render(<ChatThread items={[item({ content: "Digeser [S11", citations: [], status: "streaming" })]} />);
    expect(document.body.textContent).not.toMatch(/\[S/);
  });

  test("an unnamed speaker keeps their whole label", () => {
    render(<ChatThread items={[item({ content: "Tadi [S11].", citations: [cite({ speaker: "Pembicara 2", user_id: null })] })]} />);
    expect(screen.getByRole("link", { name: "31:42 · Pembicara 2" })).toBeInTheDocument();
  });

  test("lines starting with a dash become a list and **bold** becomes emphasis", () => {
    render(<ChatThread items={[item({ content: "Ada **dua** hal:\n\n- Satu [S11]\n- Dua", citations: [cite()] })]} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("dua").tagName).toBe("B");
  });

  test("text from the model is rendered as text, never as HTML", () => {
    render(<ChatThread items={[item({ content: '<img src=x onerror="alert(1)"> <b>tebal</b>' })]} />);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });

  test("a user question keeps its line breaks", () => {
    render(<ChatThread items={[{ key: "u", role: "user", content: "baris 1\nbaris 2", citations: [], status: "done" }]} />);
    expect(screen.getByText(/baris 1/)).toHaveStyle({ whiteSpace: "pre-wrap" });
  });

  test("the thread is a busy live region only while streaming", () => {
    const { rerender } = render(<ChatThread items={[item({ content: "Hai", status: "streaming" })]} />);
    expect(screen.getByRole("log", { name: "Percakapan dengan Comi" })).toHaveAttribute("aria-busy", "true");
    rerender(<ChatThread items={[item({ content: "Hai", status: "done" })]} />);
    expect(screen.getByRole("log", { name: "Percakapan dengan Comi" })).toHaveAttribute("aria-busy", "false");
  });
});

// --- percakapan lama: kutipan tersimpan sebelum field baru ada ---------------------------------------------

describe("citations saved by an older version", () => {
  const { meeting_started_at: _a, user_id: _b, ...legacy } = cite();

  test("a citation without a meeting date or speaker id still renders as a chip", () => {
    render(<ChatThread items={[{ key: "a", role: "assistant", content: "Digeser [S11].", citations: [legacy as CitationDto], status: "done" }]} />);
    const link = screen.getByRole("link", { name: "31:42 · Dimas Pratama" }); // tanpa user_id tak bisa dibedakan nama dari label: ditulis utuh
    expect(link).toHaveAttribute("href", "/meetings/12?t=1902");
    expect(link.style.getPropertyValue("--c")).toBe("var(--speaker-unknown)"); // pembicara tak diketahui = warna netral, bukan "sNaN"
  });

  test("the sources rail leaves the date out instead of crashing", () => {
    render(<SourcesRail citations={[legacy as CitationDto]} />);
    expect(screen.getByRole("link", { name: /Sprint Planning Tim Produk/ })).toHaveTextContent("1 kutipan");
    expect(screen.getByRole("link", { name: /Sprint Planning Tim Produk/ })).not.toHaveTextContent(/undefined|NaN|Invalid/);
  });

  test("a date that cannot be read is treated the same way", () => {
    render(<SourcesRail citations={[cite({ meeting_started_at: "bukan tanggal" })]} />);
    expect(screen.getByRole("link", { name: /Sprint Planning Tim Produk/ })).toHaveTextContent("1 kutipan");
  });

  test("a whole reopened conversation of such messages loads", async () => {
    serve({
      sessions: [{ id: 7, title: "Lama", created_at: "2026-12-15T01:00:00Z" }],
      detail: { 7: { id: 7, title: "Lama", created_at: "x", messages: [{ id: 2, role: "assistant", content: "Digeser [S11].", citations: [legacy], created_at: "x" }] } },
    });
    await ready();
    expect(await screen.findByRole("link", { name: "31:42 · Dimas Pratama" })).toBeInTheDocument();
  });

  test("an old unnamed speaker keeps the number in the label", () => {
    render(<ChatThread items={[{ key: "a", role: "assistant", content: "Tadi [S11].", citations: [{ ...legacy, speaker: "Pembicara 1" } as CitationDto], status: "done" }]} />);
    expect(screen.getByRole("link", { name: "31:42 · Pembicara 1" })).toBeInTheDocument();
  });
});

test("the composer's label is visually hidden, not printed inside the box", async () => {
  serve();
  await ready();
  expect(cssOf("Composer")).toMatch(/\.sr\s*\{[^}]*clip/);
  expect(composer().previousElementSibling?.className).toMatch(/sr/);
});

// --- SourcesRail --------------------------------------------------------------------------------------------

describe("SourcesRail", () => {
  test("groups citations by meeting, counts distinct segments and keeps first-seen order", () => {
    const list = [cite({ segment_id: 1, meeting_id: 8, meeting_title: "Review Desain" }), cite({ segment_id: 2 }), cite({ segment_id: 3 }), cite({ segment_id: 3 })];
    render(<SourcesRail citations={list} />);
    const rows = screen.getAllByRole("link");
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/meetings/8", "/meetings/12"]);
    expect(within(rows[0]).getByText(/1 kutipan/)).toBeInTheDocument();
    expect(within(rows[1]).getByText(/2 kutipan/)).toBeInTheDocument();
  });
});
