"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { t, type MessageKey } from "@/i18n/core";
import { datePresets, formatShortDate, todayInJakarta, type DatePreset } from "@/lib/dates";
import { hasActiveFilter, type MeetingsFilter } from "@/lib/meetingsQuery";
import type { MeetingStatus } from "@/lib/types";
import Icon from "./Icon";
import type { DirectoryUser } from "./ParticipantPicker";
import s from "./MeetingsToolbar.module.css";
import { useT } from "@/i18n/provider";

type Props = {
  filter: MeetingsFilter;
  /** Direktori untuk saringan peserta; null selama dimuat atau bila gagal (kontrol disembunyikan). */
  users: DirectoryUser[] | null;
  onChange: (patch: Partial<MeetingsFilter>, mode?: "push" | "replace") => void;
};

const DEBOUNCE_MS = 300;

/** Pilihan status di UI dan status API yang diwakilinya ("Diproses" mencakup yang masih antre). */
const STATUS_CHOICES: { value: string; label: MessageKey; statuses: MeetingStatus[] }[] = [
  { value: "", label: "meetingsToolbar.semua_status", statuses: [] },
  { value: "done", label: "status.done", statuses: ["done"] },
  { value: "processing", label: "status.processing", statuses: ["queued", "processing"] },
  { value: "failed", label: "status.failed", statuses: ["failed"] },
  { value: "uploading", label: "status.uploading", statuses: ["uploading"] },
];

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function statusValue(statuses: MeetingStatus[]): string {
  return STATUS_CHOICES.find((c) => sameSet(c.statuses, statuses))?.value ?? "custom";
}

const PRESET_LABEL: Record<DatePreset, MessageKey> = { "7d": "meetingsToolbar.preset_7d", "30d": "meetingsToolbar.preset_30d", month: "meetingsToolbar.preset_month" };

function dateValue(f: MeetingsFilter, today: string): string {
  if (!f.from && !f.to) return "";
  const hit = (Object.entries(datePresets(today)) as [DatePreset, { from: string; to: string }][]).find(([, r]) => r.from === f.from && r.to === f.to);
  return hit ? hit[0] : "custom";
}

function customLabel(f: MeetingsFilter): string {
  if (f.from && f.to) return `${formatShortDate(f.from)} – ${formatShortDate(f.to)}`;
  return f.from ? t("meetingsToolbar.from_date", { date: formatShortDate(f.from) }) : t("meetingsToolbar.until_date", { date: formatShortDate(f.to as string) });
}

export default function MeetingsToolbar({ filter, users, onChange }: Props) {
  const t = useT();
  const today = todayInJakarta();
  const [text, setText] = useState(filter.q);
  const emitted = useRef(filter.q);

  // Perubahan q dari luar (hapus saringan, tombol kembali) menimpa kotak; yang kita kirim sendiri tidak, agar ketikan tak terpotong.
  useEffect(() => {
    if (filter.q !== emitted.current) {
      emitted.current = filter.q;
      setText(filter.q);
    }
  }, [filter.q]);

  useEffect(() => {
    const next = text.trim();
    if (next === emitted.current) return;
    const timer = setTimeout(() => {
      emitted.current = next;
      onChange({ q: next }, "replace");
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, onChange]);

  const status = statusValue(filter.status);
  const date = dateValue(filter, today);

  return (
    <div className={s.bar} role="search" aria-label={t("meetingsToolbar.saring_rapat")}>
      <label className={s.search}>
        <Icon name="search" size={18} />
        <input
          type="search"
          aria-label={t("meetingsToolbar.cari_rapat")}
          placeholder={t("meetingsToolbar.cari_judul_peserta_atau_isi")}
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      <Chip>
        <select
          aria-label={t("meetingsToolbar.status")}
          value={status}
          onChange={(e) => {
            const choice = STATUS_CHOICES.find((c) => c.value === e.target.value);
            if (choice) onChange({ status: choice.statuses });
          }}
        >
          {STATUS_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {t(c.label)}
            </option>
          ))}
          {status === "custom" && <option value="custom">{t("meetingsToolbar.beberapa_status")}</option>}
        </select>
      </Chip>

      <Chip>
        <select
          aria-label={t("meetingsToolbar.tanggal")}
          value={date}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "") onChange({ from: null, to: null });
            else if (v !== "custom") onChange(datePresets(today)[v as DatePreset]);
          }}
        >
          <option value="">{t("meetingsToolbar.semua_tanggal")}</option>
          {(Object.keys(PRESET_LABEL) as DatePreset[]).map((k) => (
            <option key={k} value={k}>
              {t(PRESET_LABEL[k])}
            </option>
          ))}
          {date === "custom" && <option value="custom">{customLabel(filter)}</option>}
        </select>
      </Chip>

      {users && users.length > 0 && (
        <Chip>
          <select aria-label={t("meetingsToolbar.peserta")} value={filter.participant === null ? "" : String(filter.participant)} onChange={(e) => onChange({ participant: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t("meetingsToolbar.semua_peserta")}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
            {filter.participant !== null && !users.some((u) => u.id === filter.participant) && <option value={filter.participant}>{t("meetingsToolbar.peserta_lain")}</option>}
          </select>
        </Chip>
      )}

      <button type="button" className={s.toggle} aria-pressed={filter.mine} onClick={() => onChange({ mine: !filter.mine })}>
        {t("meetingsToolbar.milikku")}
      </button>
      <button type="button" className={s.toggle} aria-pressed={filter.review} onClick={() => onChange({ review: !filter.review })}>
        {t("meetingsToolbar.perlu_dicek")}
      </button>

      {hasActiveFilter(filter) && (
        <button type="button" className={s.reset} onClick={() => onChange({ q: "", status: [], mine: false, review: false, from: null, to: null, participant: null })}>
          {t("meetingsToolbar.atur_ulang")}
        </button>
      )}
    </div>
  );
}

/** Pembungkus pil untuk <select> bawaan, dengan tanda panah sendiri. */
function Chip({ children }: { children: ReactNode }) {
  return <span className={s.chip}>{children}</span>;
}
