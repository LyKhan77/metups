"use client";

import Link from "next/link";
import { t, type MessageKey } from "@/i18n/core";
import { formatDuration, formatMeetingMeta } from "@/lib/dates";
import { initials } from "@/lib/names";
import { speakerKeyFor } from "@/lib/speakers";
import type { SortKey, SortOrder } from "@/lib/meetingsQuery";
import type { MeetingListItem } from "@/lib/types";
import Avatar from "./Avatar";
import MeetingStatus from "./MeetingStatus";
import s from "./MeetingsTable.module.css";
import { useT } from "@/i18n/provider";

const MAX_AVATARS = 4;

type Props = {
  items: MeetingListItem[];
  sort: SortKey;
  order: SortOrder;
  onSort: (key: SortKey) => void;
  busy?: boolean;
  /** Bila ada, tabel mendapat kolom kotak centang di depan. */
  selection?: { selected: ReadonlySet<number>; onToggle: (id: number) => void; onToggleAll: (all: boolean) => void };
};

const COLUMNS: { key: SortKey | null; label: MessageKey }[] = [
  { key: "title", label: "meetingsTable.col_title" },
  { key: "date", label: "meetingsTable.col_date" },
  { key: "duration", label: "meetingsTable.col_duration" },
  { key: null, label: "meetingsTable.col_participants" },
  { key: null, label: "meetingsTable.col_tasks" },
  { key: "status", label: "meetingsToolbar.status" },
];

export default function MeetingsTable({ items, sort, order, onSort, busy = false, selection }: Props) {
  const t = useT();
  const picked = selection ? items.filter((m) => selection.selected.has(m.id)).length : 0;
  return (
    <table className={s.table} aria-busy={busy || undefined}>
      <caption className="sr-only">{t("meetingsTable.daftar_rapat")}</caption>
      <thead>
        <tr>
          {selection && (
            <th scope="col" className={s.pick}>
              <input
                type="checkbox"
                aria-label={t("meetingsTable.pilih_semua_rapat_di_halaman")}
                checked={picked > 0 && picked === items.length}
                ref={(el) => {
                  if (el) el.indeterminate = picked > 0 && picked < items.length;
                }}
                onChange={(e) => selection.onToggleAll(e.target.checked)}
              />
            </th>
          )}
          {COLUMNS.map((c) => {
            const active = c.key !== null && c.key === sort;
            return (
              <th key={c.label} scope="col" aria-sort={c.key === null ? undefined : active ? (order === "asc" ? "ascending" : "descending") : "none"}>
                {c.key === null ? (
                  t(c.label)
                ) : (
                  <button type="button" className={s.sort} onClick={() => onSort(c.key as SortKey)}>
                    {t(c.label)}
                    <span className={s.arrow} aria-hidden="true">
                      {active ? (order === "asc" ? "↑" : "↓") : ""}
                    </span>
                  </button>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {items.map((m) => (
          <Row key={m.id} meeting={m} selection={selection} />
        ))}
      </tbody>
    </table>
  );
}

function noteOf(m: MeetingListItem): string | null {
  if (m.recap) return m.recap;
  if (m.status === "done") return t("meetingsTable.no_recap");
  if (m.status === "failed") return t("meetingsTable.failed");
  return null;
}

function Row({ meeting: m, selection }: { meeting: MeetingListItem; selection: Props["selection"] }) {
  const t = useT();
  const note = noteOf(m);
  const shown = m.participants.slice(0, MAX_AVATARS);
  const extra = m.participants.length - shown.length;
  return (
    <tr>
      {selection && (
        <td className={s.pick}>
          <input type="checkbox" aria-label={t("meetingsTable.pick", { title: m.title })} checked={selection.selected.has(m.id)} onChange={() => selection.onToggle(m.id)} />
        </td>
      )}
      <td className={s.titleCell}>
        <Link href={`/meetings/${m.id}`} className={s.title}>
          {m.title}
        </Link>
        {note && <span className={s.note}>{note}</span>}
      </td>
      <td className={`${s.cDate} ${s.date} num`}>{formatMeetingMeta(m.started_at, null)}</td>
      <td className={`${s.cDuration} num`}>{m.duration_s === null ? "–" : formatDuration(m.duration_s)}</td>
      <td className={s.cPeople}>
        <span className={s.stack}>
          {shown.map((p) => (
            <Avatar key={p.id} speaker={speakerKeyFor(p.id)} initials={initials(p.name)} label={p.name} />
          ))}
          {extra > 0 && <span className={s.more}>+{extra}</span>}
          {m.unnamed_speakers > 0 && <Avatar speaker="s0" initials="?" unknown />}
        </span>
      </td>
      <td className={`${s.cTasks} num`}>{m.status === "done" ? m.task_count : "–"}</td>
      <td className={s.cStatus}>
        <MeetingStatus meeting={m} />
      </td>
    </tr>
  );
}
