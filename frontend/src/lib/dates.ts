import { currentLocale, t } from "@/i18n/core";

const TZ = "Asia/Jakarta";
// Nama hari dan bulan ditulis sendiri (bukan Intl) agar hasilnya tak bergantung pada ICU peramban. Hari mulai dari Minggu.
const NAMES = {
  id: {
    days: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"],
    daysLong: ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"],
    months: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"],
  },
  en: {
    days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    daysLong: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
} as const;
const names = () => NAMES[currentLocale()];

/** Nama hari singkat untuk indeks mulai Senin (0 = Senin … 6 = Minggu). */
export const weekdayShort = (mondayIndex: number): string => names().days[(mondayIndex + 1) % 7];

// en-US dipakai hanya untuk memecah bagian tanggal; singkatan Indonesia ditulis sendiri agar tidak bergantung pada ICU peramban.
const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  weekday: "short",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatDuration(seconds: number): string {
  if (seconds < 60) return t("dates.under_minute");
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return t("dates.minutes", { m });
  return m === 0 ? t("dates.hours", { h }) : t("dates.hours_minutes", { h, m: String(m).padStart(2, "0") });
}

/** "Sen, 14 Des · 09:30 · 1 j 12 mnt" dalam zona Asia/Jakarta; durasi dilewati bila belum diketahui. */
export function formatMeetingMeta(startedAt: string, durationS: number | null): string {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(startedAt)).map((x) => [x.type, x.value]));
  const day = names().days[EN_WEEKDAYS.indexOf(p.weekday)];
  const base = `${day}, ${Number(p.day)} ${names().months[Number(p.month) - 1]} · ${p.hour}:${p.minute}`;
  return durationS === null ? base : `${base} · ${formatDuration(durationS)}`;
}

const LOCAL_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Waktu dinding Jakarta untuk `<input type="datetime-local">`, presisi menit: "2026-12-15T00:30". */
export function nowInJakartaLocal(now: Date = new Date()): string {
  const p = Object.fromEntries(LOCAL_PARTS.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Nilai datetime-local (dibaca sebagai waktu Jakarta) menjadi ISO berzona. Jakarta tidak memakai DST, jadi +07:00 tetap. */
export function jakartaLocalToIso(local: string): string {
  return `${local.length === 16 ? `${local}:00` : local}+07:00`;
}

/** "10 Des 2026" dalam zona Asia/Jakarta. */
export function formatDate(iso: string): string {
  const p = Object.fromEntries(LOCAL_PARTS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${Number(p.day)} ${names().months[Number(p.month) - 1]} ${p.year}`;
}

/** Selang waktu dalam bahasa sehari-hari dari detik yang dihitung server: "baru saja", "12 menit lalu", "2 jam lalu", "3 hari lalu". */
export function formatIdle(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return t("dates.idle_now");
  if (minutes < 60) return t("dates.idle_minutes", { count: minutes });
  if (minutes < 24 * 60) return t("dates.idle_hours", { count: Math.floor(minutes / 60) });
  return t("dates.idle_days", { count: Math.floor(minutes / (24 * 60)) });
}

/** Tanggal polos "2026-12-18" menjadi "18 Des" (tanpa konversi zona waktu; ini tanggal kalender, bukan saat). */
export function formatShortDate(ymd: string): string {
  const [, m, day] = ymd.split("-");
  return `${Number(day)} ${names().months[Number(m) - 1]}`;
}

/** Tanggal hari ini di Jakarta, "YYYY-MM-DD". */
export const todayInJakarta = (now: Date = new Date()): string => nowInJakartaLocal(now).slice(0, 10);

/** Selisih hari kalender dari `today` ke `ymd` (negatif = sudah lewat). */
export function daysUntil(ymd: string, today: string): number {
  const at = (s: string) => Date.UTC(...(s.split("-").map(Number) as [number, number, number]).map((n, i) => (i === 1 ? n - 1 : n)) as [number, number, number]);
  return Math.round((at(ymd) - at(today)) / 86_400_000);
}

/** Tanggal kalender `ymd` digeser `n` hari ("YYYY-MM-DD"); murni kalender, tanpa zona waktu atau DST. */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export type DatePreset = "7d" | "30d" | "month";

/** Rentang tanggal untuk saringan cepat; semuanya inklusif dan berakhir hari ini (`today` = "YYYY-MM-DD"). */
export function datePresets(today: string): Record<DatePreset, { from: string; to: string }> {
  return {
    "7d": { from: addDays(today, -6), to: today },
    "30d": { from: addDays(today, -29), to: today },
    month: { from: `${today.slice(0, 7)}-01`, to: today },
  };
}

/** Hari kalender Jakarta dari sebuah saat ("YYYY-MM-DD"); pukul 00:30 WIB sudah hari berikutnya meski UTC masih kemarin. */
export const dayOf = (iso: string): string => nowInJakartaLocal(new Date(iso)).slice(0, 10);

/** "Rabu, 16 Des" dari tanggal kalender polos; `withYear` menambahkan tahun ("Senin, 29 Des 2025"). */
export function formatDayLong(ymd: string, withYear = false): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const base = `${names().daysLong[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${names().months[m - 1]}`;
  return withYear ? `${base} ${y}` : base;
}

/** Tujuh hari (Senin sampai Minggu) dari minggu yang memuat `ymd`. */
export function weekOf(ymd: string): string[] {
  const [y, m, d] = ymd.split("-").map(Number);
  const sinceMonday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const monday = addDays(ymd, -sinceMonday);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** "14:00 · 48 mnt" (waktu Jakarta); durasi dilewati bila belum diketahui. */
export function formatMeetingTime(startedAt: string, durationS: number | null): string {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(startedAt)).map((x) => [x.type, x.value]));
  const clock = `${p.hour}:${p.minute}`;
  return durationS === null ? clock : `${clock} · ${formatDuration(durationS)}`;
}
