import { t } from "@/i18n/core";
import { ApiError, apiStream } from "./api";

export type SseEvent = { event: string; data: unknown };

function parseBlock(block: string): SseEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line === "" || line.startsWith(":")) continue; // baris kosong dan komentar (keepalive)
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1); // hanya satu spasi pertama yang dibuang
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (data.length === 0) return null; // tanpa data tak ada peristiwa (sesuai spesifikasi SSE)
  const raw = data.join("\n");
  try {
    return { event, data: JSON.parse(raw) };
  } catch {
    return { event, data: raw };
  }
}

/**
 * Membaca aliran text/event-stream menjadi peristiwa. Menangani potongan yang terbelah di mana saja (termasuk di tengah karakter
 * multi-byte dan di tengah CRLF). Peristiwa yang belum lengkap saat aliran putus dibuang, bukan ditebak.
 */
export async function* parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  function* drain(): Generator<SseEvent> {
    for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
      const event = parseBlock(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) yield event;
    }
  }

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const tail = buffer.endsWith("\r") ? "\r" : ""; // mungkin separuh "\r\n": tunggu potongan berikutnya
      buffer = buffer.slice(0, buffer.length - tail.length).replace(/\r\n?/g, "\n") + tail;
      yield* drain();
    }
    buffer = (buffer + decoder.decode()).replace(/\r\n?/g, "\n");
    yield* drain();
  } finally {
    await reader.cancel().catch(() => undefined); // berhenti membaca (mis. pemanggil keluar dari loop) harus melepas koneksi
  }
}

/** Mengirim pertanyaan ke Comi dan mengalirkan peristiwa jawabannya. `fetch` + stream karena EventSource tak mendukung POST. */
export async function* postMessageStream(sessionId: number, content: string, signal: AbortSignal): AsyncGenerator<SseEvent> {
  const res = await apiStream(`/chat/sessions/${sessionId}/messages`, { content }, signal);
  if (!res.body) throw new ApiError(0, t("sse.no_answer"));
  yield* parseSse(res.body);
}
