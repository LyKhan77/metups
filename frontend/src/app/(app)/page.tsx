"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Button from "@/components/Button";
import Home, { type HomeFilter } from "@/components/Home";
import { ApiError, apiFetch, apiFetchWithTotal } from "@/lib/api";
import { todayInJakarta, weekOf } from "@/lib/dates";
import { countByDay } from "@/lib/days";
import { useMe } from "@/lib/me";
import type { MeetingListItem } from "@/lib/types";
import s from "@/components/Home.module.css";
import { useT } from "@/i18n/provider";

type Feed = { status: "loading" } | { status: "ready"; meetings: MeetingListItem[]; busy: boolean } | { status: "error" };

const FEED_LIMIT = 30;

const feedQuery = (filter: HomeFilter) => {
  const p = new URLSearchParams({ limit: String(FEED_LIMIT) });
  if (filter === "mine") p.set("mine", "true");
  if (filter === "review") p.set("review", "true");
  return p.toString();
};

export default function BerandaPage() {
  const t = useT();
  const me = useMe();
  const today = useMemo(() => todayInJakarta(), []);
  const [filter, setFilter] = useState<HomeFilter>("all");
  const [feed, setFeed] = useState<Feed>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [weekCounts, setWeekCounts] = useState<Record<string, number>>({});
  const [reviewCount, setReviewCount] = useState<number | null>(null);

  // Minggu ini dan hitungan "perlu dicek" melengkapi halaman; bila gagal, umpan tetap tampil tanpa keduanya.
  useEffect(() => {
    const week = weekOf(today);
    apiFetch<MeetingListItem[]>(`/meetings?from=${week[0]}&to=${week[6]}&limit=200`)
      .then((items) => setWeekCounts(countByDay(items)))
      .catch(() => {});
    apiFetchWithTotal<MeetingListItem[]>("/meetings?review=true&limit=1")
      .then(({ total }) => setReviewCount(total))
      .catch(() => {});
  }, [today]);

  useEffect(() => {
    let stale = false;
    setFeed((prev) => (prev.status === "ready" ? { ...prev, busy: true } : { status: "loading" }));
    apiFetch<MeetingListItem[]>(`/meetings?${feedQuery(filter)}`)
      .then((meetings) => {
        if (!stale) setFeed({ status: "ready", meetings, busy: false });
      })
      .catch((e: unknown) => {
        if (stale || (e instanceof ApiError && e.status === 401)) return;
        setFeed({ status: "error" });
      });
    return () => {
      stale = true;
    };
  }, [filter, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (feed.status === "ready") {
    return <Home name={me.name} today={today} meetings={feed.meetings} weekCounts={weekCounts} reviewCount={reviewCount} filter={filter} onFilter={setFilter} busy={feed.busy} />;
  }
  return (
    <div className={s.page}>
      <h1 className={s.greeting}>{t("home.greeting", { name: me.name.trim().split(/\s+/)[0] })}</h1>
      {feed.status === "loading" ? (
        <p className={s.lead} role="status">
          {t("page_home.memuat_rapat")}
        </p>
      ) : (
        <div role="alert">
          <p className={s.lead}>{t("page_home.tidak_bisa_memuat_rapat")}</p>
          <p style={{ marginTop: "var(--space-md)" }}>
            <Button variant="ghost" onClick={retry}>
              {t("page_home.coba_lagi")}
            </Button>
          </p>
        </div>
      )}
    </div>
  );
}
