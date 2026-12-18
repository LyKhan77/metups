import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError, setCsrfToken } from "@/lib/api";
import { parseSse, postMessageStream, type SseEvent } from "@/lib/sse";
import { jsonResponse } from "./helpers";

const enc = new TextEncoder();

function streamOf(chunks: (string | Uint8Array)[], onCancel?: () => void): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) {
        const c = chunks[i++];
        controller.enqueue(typeof c === "string" ? enc.encode(c) : c);
      } else controller.close();
    },
    cancel: onCancel,
  });
}

async function collect(it: AsyncIterable<SseEvent>): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe("parseSse", () => {
  test("parseSse handles event split across chunks", async () => {
    expect(await collect(parseSse(streamOf(["event: delta\nda", 'ta: {"t":"ha"}\n\n'])))).toEqual([{ event: "delta", data: { t: "ha" } }]);
  });

  test("several events in one chunk", async () => {
    const got = await collect(parseSse(streamOf(['event: thinking\ndata: {}\n\nevent: done\ndata: {"message_id":7}\n\n'])));
    expect(got).toEqual([
      { event: "thinking", data: {} },
      { event: "done", data: { message_id: 7 } },
    ]);
  });

  test("an event cut at every possible byte boundary still parses the same", async () => {
    const wire = 'event: delta\ndata: {"text":"Rilis"}\n\nevent: done\ndata: {"message_id":1}\n\n';
    const whole = await collect(parseSse(streamOf([wire])));
    for (let cut = 1; cut < wire.length; cut++) expect(await collect(parseSse(streamOf([wire.slice(0, cut), wire.slice(cut)]))), `cut ${cut}`).toEqual(whole);
  });

  test("parseSse ignores comment lines and handles CRLF", async () => {
    const got = await collect(parseSse(streamOf([": keepalive\r\nevent: delta\r\ndata: {\"a\":1}\r\n\r\n"])));
    expect(got).toEqual([{ event: "delta", data: { a: 1 } }]);
  });

  test("a CRLF pair split between chunks is one line break", async () => {
    const got = await collect(parseSse(streamOf(["event: delta\r", '\ndata: {"a":1}\r\n\r', "\n"])));
    expect(got).toEqual([{ event: "delta", data: { a: 1 } }]);
  });

  test("a bare CR also ends a line", async () => {
    expect(await collect(parseSse(streamOf(['event: delta\rdata: {"a":1}\r\r'])))).toEqual([{ event: "delta", data: { a: 1 } }]);
  });

  test("data lines of one event are joined with a newline", async () => {
    const got = await collect(parseSse(streamOf(["event: x\ndata: [1,\ndata: 2]\n\n"])));
    expect(got).toEqual([{ event: "x", data: [1, 2] }]);
  });

  test("an event without a name is called message", async () => {
    expect(await collect(parseSse(streamOf(['data: {"a":1}\n\n'])))).toEqual([{ event: "message", data: { a: 1 } }]);
  });

  test("data that is not JSON arrives as the raw string", async () => {
    expect(await collect(parseSse(streamOf(["event: note\ndata: halo dunia\n\n"])))).toEqual([{ event: "note", data: "halo dunia" }]);
  });

  test("only one leading space after the colon is dropped", async () => {
    const got = await collect(parseSse(streamOf(["event:x\ndata:  spasi dua\n\n"])));
    expect(got).toEqual([{ event: "x", data: " spasi dua" }]);
  });

  test("extra blank lines and empty blocks produce nothing", async () => {
    expect(await collect(parseSse(streamOf(["\n\n\n: ping\n\n", 'event: a\ndata: {}\n\n\n\n'])))).toEqual([{ event: "a", data: {} }]);
  });

  test("an event that never got its blank line is dropped, because the stream was cut", async () => {
    expect(await collect(parseSse(streamOf(['event: done\ndata: {"message_id":1}\n\nevent: delta\ndata: {"te'])))).toEqual([{ event: "done", data: { message_id: 1 } }]);
  });

  test("multi-byte characters split across chunks are decoded intact", async () => {
    const bytes = enc.encode('event: delta\ndata: {"text":"Kuota ☄ é"}\n\n');
    const cut = bytes.indexOf(0xe2) + 1; // di tengah tanda ☄ (tiga byte)
    const got = await collect(parseSse(streamOf([bytes.slice(0, cut), bytes.slice(cut)])));
    expect(got).toEqual([{ event: "delta", data: { text: "Kuota ☄ é" } }]);
  });

  test("breaking out of the loop cancels the underlying stream", async () => {
    const cancel = vi.fn();
    for await (const _ of parseSse(streamOf(["event: a\ndata: {}\n\nevent: b\ndata: {}\n\n", "event: c\ndata: {}\n\n"], cancel))) break;
    expect(cancel).toHaveBeenCalled();
  });

  test("an empty stream gives no events", async () => {
    expect(await collect(parseSse(streamOf([])))).toEqual([]);
  });
});

describe("postMessageStream", () => {
  afterEach(() => setCsrfToken(null));

  test("posts the content with cookies, CSRF and the abort signal, then yields the events", async () => {
    setCsrfToken("tok");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(streamOf(['event: done\ndata: {"message_id":3}\n\n']), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const ctl = new AbortController();
    expect(await collect(postMessageStream(5, "Apa soal kuota?", ctl.signal))).toEqual([{ event: "done", data: { message_id: 3 } }]);
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/chat/sessions/5/messages");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", signal: ctl.signal, body: JSON.stringify({ content: "Apa soal kuota?" }) });
    const headers = new Headers(init!.headers);
    expect(headers.get("X-CSRF-Token")).toBe("tok");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  test("a refused request throws the server's message before any event", async () => {
    setCsrfToken("tok");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ detail: "Percakapan tidak ditemukan." }, 404));
    await expect(collect(postMessageStream(5, "hai", new AbortController().signal))).rejects.toMatchObject({ status: 404, detail: "Percakapan tidak ditemukan." });
  });

  test("a network failure becomes a plain ApiError", async () => {
    setCsrfToken("tok");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(collect(postMessageStream(5, "hai", new AbortController().signal))).rejects.toBeInstanceOf(ApiError);
  });

  test("an aborted request surfaces the abort, not an ApiError", async () => {
    setCsrfToken("tok");
    const ctl = new AbortController();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      ctl.abort();
      throw new DOMException("aborted", "AbortError");
    });
    await expect(collect(postMessageStream(5, "hai", ctl.signal))).rejects.toMatchObject({ name: "AbortError" });
  });

  test("a response without a body is an error, not a silent empty answer", async () => {
    setCsrfToken("tok");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    await expect(collect(postMessageStream(5, "hai", new AbortController().signal))).rejects.toBeInstanceOf(ApiError);
  });
});
