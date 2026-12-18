"use client";

import Link from "next/link";
import { formatDayLong } from "@/lib/dates";
import type { MeetingListItem } from "@/lib/types";
import { ButtonLink } from "./Button";
import AskPanel from "./AskPanel";
import DayFeed from "./DayFeed";
import Seg from "./Seg";
import TaskList from "./TaskList";
import WeekStrip from "./WeekStrip";
import s from "./Home.module.css";
import { useT } from "@/i18n/provider";

export type HomeFilter = "all" | "mine" | "review";

type Props = {
  name: string;
  /** Hari ini di Jakarta, "YYYY-MM-DD". */
  today: string;
  meetings: MeetingListItem[];
  /** Jumlah rapat per hari untuk minggu berjalan. */
  weekCounts: Record<string, number>;
  /** Jumlah rapat yang perlu dicek; null selama belum diketahui. */
  reviewCount: number | null;
  filter: HomeFilter;
  onFilter: (filter: HomeFilter) => void;
  /** Umpan sedang dimuat ulang (saringan baru). */
  busy?: boolean;
};

/** Beranda: umpan rapat per hari, lalu kolom pendamping (minggu ini, tugas, Tanya Comi). */
export default function Home({ name, today, meetings, weekCounts, reviewCount, filter, onFilter, busy = false }: Props) {
  const t = useT();
  const firstName = name.trim().split(/\s+/)[0];
  const empty = meetings.length === 0;
  return (
    <div className={s.page}>
      <header className={s.head}>
        <p className={`${s.eyebrow} num`}>{formatDayLong(today)}</p>
        <h1 className={s.greeting}>{t("home.greeting", { name: firstName })}</h1>
      </header>
      <div className={s.columns}>
        <section className={s.main} aria-label={t("home.aktivitas_rapat")} aria-busy={busy || undefined}>
          <div className={s.filter}>
            <Seg
              label={t("home.saring_rapat")}
              value={filter}
              onChange={onFilter}
              options={[
                { value: "all", label: t("home.semua") },
                { value: "mine", label: t("home.milikku") },
                { value: "review", label: reviewCount === null ? t("home.perlu_dicek") : `${t("home.perlu_dicek")} · ${reviewCount}` },
              ]}
            />
          </div>
          {empty ? (
            <div className={s.emptyBlock}>
              {filter === "all" ? (
                <>
                  <p className={s.empty}>{t("home.rekam_rapat_pertamamu_atau_unggah")}</p>
                  <ButtonLink href="/meetings/new">{t("home.buat_rapat")}</ButtonLink>
                </>
              ) : (
                <p className={s.empty}>{t("home.tidak_ada_rapat_untuk_saringan")}</p>
              )}
            </div>
          ) : (
            <div className={busy ? s.dim : undefined}>
              <DayFeed meetings={meetings} today={today} />
            </div>
          )}
          {!empty && (
            <Link href="/meetings" className={s.more}>
              {t("home.lihat_semua_rapat")}
            </Link>
          )}
        </section>
        <aside aria-label={t("home.untukmu")} className={s.aside}>
          <WeekStrip today={today} counts={weekCounts} />
          <TaskList />
          <AskPanel />
        </aside>
      </div>
    </div>
  );
}
