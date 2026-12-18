"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { daysUntil, formatShortDate, todayInJakarta } from "@/lib/dates";
import type { TaskRowDto } from "@/lib/types";
import Button from "./Button";
import Tag from "./Tag";
import s from "./TaskList.module.css";
import { useT } from "@/i18n/provider";

type State = { status: "loading" } | { status: "ready"; items: TaskRowDto[] } | { status: "error" };

function DueTag({ due, today }: { due: string; today: string }) {
  const t = useT();
  const days = daysUntil(due, today);
  if (days < 0) return <Tag tone="danger">{t("taskList.terlambat")}</Tag>;
  if (days === 0) return <Tag tone="warning">{t("taskList.hari_ini")}</Tag>;
  if (days === 1) return <Tag tone="warning">{t("taskList.besok")}</Tag>;
  return null;
}

/** Tugas terbuka milik pengguna dari semua rapat yang boleh dilihatnya. Yang baru dicentang tetap tampil (dicoret) sampai halaman dimuat ulang. */
export default function TaskList() {
  const t = useT();
  const [state, setState] = useState<State>({ status: "loading" });
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setState({ status: "loading" });
    apiFetch<TaskRowDto[]>("/action-items?owner=me&status=open")
      .then((items) => setState({ status: "ready", items }))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setState({ status: "error" });
      });
  }, []);

  useEffect(load, [load]);

  const patchLocal = (id: number, done: boolean) =>
    setState((cur) => (cur.status === "ready" ? { status: "ready", items: cur.items.map((x) => (x.id === id ? { ...x, done } : x)) } : cur));

  async function toggle(item: TaskRowDto) {
    setNotice(null);
    patchLocal(item.id, !item.done);
    try {
      await apiFetch(`/action-items/${item.id}`, { method: "PATCH", json: { done: !item.done } });
    } catch (e) {
      patchLocal(item.id, item.done);
      if (!(e instanceof ApiError && e.status === 401)) setNotice(t("taskList.save_failed"));
    }
  }

  const today = todayInJakarta();

  return (
    <section className={s.tasks} aria-labelledby="tugas-judul">
      <h2 id="tugas-judul" className={s.heading}>
        {t("taskList.tugas_untukmu")}
      </h2>
      {state.status === "loading" && (
        <p className={s.muted} role="status">
          {t("taskList.memuat_tugas")}
        </p>
      )}
      {state.status === "error" && (
        <div role="alert">
          <p className={s.muted}>{t("taskList.tidak_bisa_memuat_tugas")}</p>
          <Button variant="ghost" size="sm" onClick={load}>
            {t("taskList.coba_lagi")}
          </Button>
        </div>
      )}
      {state.status === "ready" && state.items.length === 0 && <p className={s.muted}>{t("taskList.belum_ada_tugas_untukmu_tugas")}</p>}
      {state.status === "ready" && state.items.length > 0 && (
        <ul className={s.list}>
          {state.items.map((it) => (
            <li key={it.id} data-done={it.done}>
              <label className={s.check}>
                <input type="checkbox" checked={it.done} onChange={() => void toggle(it)} />
                <span>
                  {it.text} {it.due_date && !it.done && <DueTag due={it.due_date} today={today} />}
                </span>
              </label>
              <small className={s.meta}>
                {it.due_date ? <span className="num">{formatShortDate(it.due_date)}</span> : <span>{t("taskList.tanpa_tenggat")}</span>}
                {" · "}
                <Link href={`/meetings/${it.meeting_id}`}>{it.meeting_title}</Link>
              </small>
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p className={s.error} role="alert">
          {notice}
        </p>
      )}
    </section>
  );
}
