"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import BulkDeleteDialog, { type BulkDeleteResult } from "@/components/BulkDeleteDialog";
import Button, { ButtonLink } from "@/components/Button";
import MeetingsBulkBar from "@/components/MeetingsBulkBar";
import MeetingsTable from "@/components/MeetingsTable";
import MeetingsToolbar from "@/components/MeetingsToolbar";
import type { DirectoryUser } from "@/components/ParticipantPicker";
import Pagination from "@/components/Pagination";
import { ApiError, apiBlob, apiFetch, apiFetchWithTotal } from "@/lib/api";
import { downloadBlob } from "@/lib/download";
import { DEFAULT_FILTER, PAGE_SIZE, hasActiveFilter, toApiQuery, type SortKey } from "@/lib/meetingsQuery";
import type { MeetingListItem } from "@/lib/types";
import { useMeetingsFilter } from "@/lib/useMeetingsFilter";
import s from "@/components/MeetingsPage.module.css";
import { useT } from "@/i18n/provider";

type State =
  | { status: "loading" }
  | { status: "ready"; items: MeetingListItem[]; total: number; busy: boolean }
  | { status: "error" };

/** Arah pertama saat kolom dipilih: tanggal dan durasi dari yang terbesar, judul dan status dari awal abjad. */
const FIRST_ORDER: Record<SortKey, "asc" | "desc"> = { date: "desc", duration: "desc", title: "asc", status: "asc" };

export default function MeetingsPage() {
  const t = useT();
  const { filter, update } = useMeetingsFilter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [users, setUsers] = useState<DirectoryUser[] | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string; details?: string[] } | null>(null);

  useEffect(() => {
    apiFetch<DirectoryUser[]>("/users")
      .then(setUsers)
      .catch(() => setUsers(null)); // tanpa direktori, saringan peserta disembunyikan; sisanya tetap jalan
  }, []);

  const query = filter ? toApiQuery(filter) : null;
  const page = filter?.page ?? 1;

  useEffect(() => {
    if (query === null) return;
    let stale = false;
    setState((prev) => (prev.status === "ready" ? { ...prev, busy: true } : { status: "loading" }));
    apiFetchWithTotal<MeetingListItem[]>(`/meetings?${query}`)
      .then(({ data, total }) => {
        if (stale) return;
        const count = total ?? (page - 1) * PAGE_SIZE + data.length;
        if (data.length === 0 && count > 0 && page > 1) {
          update({ page: Math.ceil(count / PAGE_SIZE) }, "replace"); // tautan lama melewati halaman terakhir
          return;
        }
        setState({ status: "ready", items: data, total: count, busy: false });
        setSelected(new Set()); // pilihan hanya berlaku untuk daftar yang sedang tampil
      })
      .catch((e: unknown) => {
        if (stale || (e instanceof ApiError && e.status === 401)) return;
        setState({ status: "error" });
      });
    return () => {
      stale = true;
    };
  }, [query, page, attempt, update]);

  const onSort = useCallback(
    (key: SortKey) => {
      if (!filter) return;
      update(key === filter.sort ? { order: filter.order === "asc" ? "desc" : "asc" } : { sort: key, order: FIRST_ORDER[key] });
    },
    [filter, update],
  );

  const active = filter ? hasActiveFilter(filter) : false;
  const ready = state.status === "ready" ? state : null;
  const chosen = useMemo(() => (ready ? ready.items.filter((m) => selected.has(m.id)) : []), [ready, selected]);
  const selection = useMemo(
    () => ({
      selected,
      onToggle: (id: number) => {
        setNotice(null);
        setSelected((cur) => {
          const next = new Set(cur);
          if (!next.delete(id)) next.add(id);
          return next;
        });
      },
      onToggleAll: (all: boolean) => {
        setNotice(null);
        setSelected(new Set(all && ready ? ready.items.map((m) => m.id) : []));
      },
    }),
    [selected, ready],
  );

  async function exportChosen() {
    setNotice(null);
    setBulkBusy(true);
    try {
      const { blob, headers } = await apiBlob("/meetings/bulk/export", { method: "POST", json: { ids: chosen.map((m) => m.id) } });
      downloadBlob(blob, "rapat-metups.zip");
      const exported = Number(headers.get("X-Exported-Count") ?? chosen.length);
      const skipped = Number(headers.get("X-Skipped-Count") ?? 0);
      setNotice({ error: false, text: t("page_meetings.exported", { count: exported }) + (skipped > 0 ? ` ${t("page_meetings.skipped_zip", { count: skipped })}` : "") });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setNotice({ error: true, text: e instanceof ApiError ? e.detail : t("page_meetings.export_failed") });
    } finally {
      setBulkBusy(false);
    }
  }

  function deleted(result: BulkDeleteResult) {
    const titles = new Map(chosen.map((m) => [m.id, m.title]));
    setDeleting(false);
    setNotice({
      error: false,
      text: t("page_meetings.deleted", { count: result.deleted.length }) + (result.skipped.length > 0 ? ` ${t("page_meetings.skipped_colon", { count: result.skipped.length })}` : ""),
      details: result.skipped.map((x) => `${titles.get(x.id) ?? t("page_meetings.meeting_n", { id: x.id })}: ${x.reason}`),
    });
    setSelected(new Set());
    setAttempt((n) => n + 1); // muat ulang daftar tanpa rapat yang sudah terhapus
  }

  const shown = ready ? ready.items.length : 0;
  const offset = (page - 1) * PAGE_SIZE;

  let summary = t("page_meetings.loading");
  if (ready) summary = ready.total === 0 ? t("page_meetings.none") : t("page_meetings.showing", { from: offset + 1, to: offset + shown, count: ready.total });

  return (
    <div className={s.page}>
      <header className={s.head}>
        <div>
          <h1 className={s.title}>{t("page_meetings.rapat")}</h1>
          {ready && (
            <p className={s.count} aria-hidden="true">
              {t(active ? "page_meetings.total_matching" : "page_meetings.total_count", { count: ready.total })}
            </p>
          )}
        </div>
        <ButtonLink href="/meetings/new" variant="primary">
          {t("page_meetings.rapat_baru")}
        </ButtonLink>
      </header>

      {filter && <MeetingsToolbar filter={filter} users={users} onChange={update} />}

      {state.status === "error" ? (
        <div role="alert" className={s.block}>
          <p className={s.note}>{t("page_meetings.tidak_bisa_memuat_rapat")}</p>
          <Button variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
            {t("page_meetings.coba_lagi")}
          </Button>
        </div>
      ) : (
        <>
          <p role="status" className={s.status}>
            {summary}
          </p>
          {notice && (
            <div role={notice.error ? "alert" : "status"} className={`${s.notice} ${notice.error ? s.noticeError : ""}`}>
              <p>{notice.text}</p>
              {notice.details && notice.details.length > 0 && (
                <ul>
                  {notice.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {chosen.length > 0 && <MeetingsBulkBar count={chosen.length} busy={bulkBusy} onExport={() => void exportChosen()} onDelete={() => setDeleting(true)} onClear={() => setSelected(new Set())} />}
          {ready && ready.items.length > 0 && filter && (
            <>
              <MeetingsTable items={ready.items} sort={filter.sort} order={filter.order} onSort={onSort} busy={ready.busy} selection={selection} />
              <Pagination page={page} pageSize={PAGE_SIZE} shown={shown} total={ready.total} onPage={(p) => update({ page: p })} />
            </>
          )}
          {ready && ready.items.length === 0 && (
            <div className={s.block}>
              {active ? (
                <>
                  <p className={s.note}>{t("page_meetings.tidak_ada_rapat_yang_cocok")}</p>
                  <Button variant="ghost" onClick={() => update({ ...DEFAULT_FILTER, sort: filter?.sort ?? "date", order: filter?.order ?? "desc" })}>
                    {t("page_meetings.hapus_saringan")}
                  </Button>
                </>
              ) : (
                <>
                  <p className={s.note}>{t("page_meetings.belum_ada_rapat")}</p>
                  <ButtonLink href="/meetings/new">{t("page_meetings.buat_rapat")}</ButtonLink>
                </>
              )}
            </div>
          )}
        </>
      )}
      {deleting && chosen.length > 0 && <BulkDeleteDialog meetings={chosen} onClose={() => setDeleting(false)} onDone={deleted} />}
    </div>
  );
}
