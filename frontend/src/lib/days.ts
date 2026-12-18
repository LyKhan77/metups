import { t } from "@/i18n/core";
import { addDays, dayOf, formatDayLong } from "./dates";

export type DayGroup<T> = {
  ymd: string;
  /** "Hari ini", "Kemarin", atau "Senin, 14 Des" (dengan tahun bila bukan tahun ini). */
  label: string;
  /** Tanggal lengkap untuk "Hari ini" dan "Kemarin" ("Selasa, 15 Des"); kosong untuk hari lain karena labelnya sudah tanggal. */
  meta: string;
  items: T[];
};

/** Mengelompokkan rapat per hari kalender Jakarta, mempertahankan urutan masuk (hari pertama muncul = grup pertama). */
export function groupByDay<T extends { started_at: string }>(items: T[], today: string): DayGroup<T>[] {
  const yesterday = addDays(today, -1);
  const groups = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const ymd = dayOf(item.started_at);
    let group = groups.get(ymd);
    if (!group) {
      const sameYear = ymd.slice(0, 4) === today.slice(0, 4);
      const relative = ymd === today ? t("days.today") : ymd === yesterday ? t("days.yesterday") : null;
      group = { ymd, label: relative ?? formatDayLong(ymd, !sameYear), meta: relative ? formatDayLong(ymd, !sameYear) : "", items: [] };
      groups.set(ymd, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}

/** Jumlah rapat per hari kalender Jakarta ("YYYY-MM-DD" -> jumlah); hari tanpa rapat tidak punya kunci. */
export function countByDay(items: { started_at: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const ymd = dayOf(item.started_at);
    counts[ymd] = (counts[ymd] ?? 0) + 1;
  }
  return counts;
}
