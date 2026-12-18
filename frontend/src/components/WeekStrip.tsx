import Link from "next/link";
import { formatDayLong, weekdayShort, weekOf } from "@/lib/dates";
import s from "./WeekStrip.module.css";
import { useT } from "@/i18n/provider";

/** Minggu berjalan (Senin sampai Minggu): hari ini disorot, tiap hari menaut ke daftar rapat hari itu. `today` = "YYYY-MM-DD" di Jakarta. */
export default function WeekStrip({ today, counts }: { today: string; counts: Record<string, number> }) {
  const t = useT();
  return (
    <section className={s.strip} role="region" aria-labelledby="minggu-judul">
      <h2 id="minggu-judul" className={s.title}>
        {t("weekStrip.minggu_ini")}
      </h2>
      <div className={s.days}>
        {weekOf(today).map((ymd, i) => {
          const n = counts[ymd] ?? 0;
          const isToday = ymd === today;
          const name = [formatDayLong(ymd), isToday && t("weekStrip.today"), n > 0 ? t("weekStrip.meetings", { count: n }) : t("weekStrip.none")].filter(Boolean).join(", ");
          return (
            <Link
              key={ymd}
              href={`/meetings?from=${ymd}&to=${ymd}`}
              className={s.day}
              aria-current={isToday ? "date" : undefined}
            >
              <span className={s.name} aria-hidden="true">
                {weekdayShort(i)}
              </span>
              <span className={`${s.date} num`} aria-hidden="true">
                {Number(ymd.slice(8))}
              </span>
              <span className={`${s.count} num`} aria-hidden="true">
                {n > 0 ? n : ""}
              </span>
              <span className="sr-only">{name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
