import type { MessageKey } from "@/i18n/core";

export type ComiState = "idle" | "listening" | "thinking" | "speaking" | "notfound";

/** Kunci teks status untuk pembaca layar (aria-label pada gambar Comi); terjemahkan dengan `t()`. */
export const COMI_LABEL_KEYS: Record<ComiState, MessageKey> = {
  idle: "comi.label.idle",
  listening: "comi.label.listening",
  thinking: "comi.label.thinking",
  speaking: "comi.label.speaking",
  notfound: "comi.label.notfound",
};

/**
 * Status Comi menurut peristiwa SSE (spec bagian 8). "listening" tidak datang dari server: klien memicunya saat pengguna mengetik.
 * Peristiwa yang tak dikenal membiarkan status apa adanya.
 */
export function stateForSseEvent(event: string, current: ComiState): ComiState {
  switch (event) {
    case "thinking":
    case "tool":
      return "thinking";
    case "delta":
    case "citations":
      return "speaking";
    case "notfound":
      return "notfound";
    case "done":
    case "error":
      return "idle";
    default:
      return current;
  }
}
