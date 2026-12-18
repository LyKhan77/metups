import { currentLocale, t } from "@/i18n/core";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

function unitFor(bytes: number): number {
  let i = 0;
  for (let v = bytes; v >= 1024 && i < UNITS.length - 1; v /= 1024) i++;
  return i;
}

const decimal = (n: number) => (currentLocale() === "id" ? n.toFixed(1).replace(".", ",") : n.toFixed(1));

/** 1536 -> "1,5 KB" (koma desimal di bahasa Indonesia, titik di Inggris; basis 1024). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const i = unitFor(bytes);
  return `${decimal(bytes / 1024 ** i)} ${UNITS[i]}`;
}

/** "1,0 dari 4,0 MB": kedua angka memakai satuan total. */
export function formatProgressBytes(loaded: number, total: number): string {
  const i = unitFor(total);
  return t("format.progress", { loaded: decimal(loaded / 1024 ** i), total: decimal(total / 1024 ** i), unit: UNITS[i] });
}

/** Detik menjadi jam putar: 1902 -> "31:42", 3725 -> "1:02:05". */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Penghitung rekaman: 75 -> "00:01:15". */
export function formatTimer(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map((v) => String(v).padStart(2, "0")).join(":");
}
