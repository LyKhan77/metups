import { t } from "@/i18n/core";

/** Pesan yang bisa ditindaklanjuti untuk kegagalan getUserMedia. */
export function micMessage(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return t("mic.denied");
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return t("mic.notfound");
  return t("mic.unavailable");
}

export type CaptureSupport = "ok" | "insecure" | "unsupported";

/** Merekam butuh konteks aman (HTTPS atau localhost) dan MediaRecorder. */
export function captureSupport(): CaptureSupport {
  if (typeof window === "undefined" || !window.isSecureContext || !navigator.mediaDevices) return "insecure";
  return typeof MediaRecorder === "undefined" ? "unsupported" : "ok";
}

export const captureNotice = (kind: Exclude<CaptureSupport, "ok">): string => t(kind === "insecure" ? "mic.insecure" : "mic.unsupported");
