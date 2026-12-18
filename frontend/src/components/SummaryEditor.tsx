"use client";

import { useId, useState } from "react";
import { ApiError } from "@/lib/api";
import type { SummaryContent, SummaryPoint } from "@/lib/types";
import Button from "./Button";
import Icon from "./Icon";
import s from "./SummaryEditor.module.css";
import type { MessageKey } from "@/i18n/core";
import { useT } from "@/i18n/provider";

type Props = { content: SummaryContent; onSave: (content: SummaryContent) => Promise<void>; onCancel: () => void };

type PointRow = SummaryPoint & { key: number };
type TaskRow = SummaryContent["action_items"][number] & { key: number };

let counter = 0;
const withKey = <T,>(rows: T[]): (T & { key: number })[] => rows.map((r) => ({ ...r, key: ++counter }));

function PointList({ label, add, noun, rows, set }: { label: string; add: MessageKey; noun: MessageKey; rows: PointRow[]; set: (r: PointRow[]) => void }) {
  const t = useT();
  return (
    <fieldset className={s.group}>
      <legend>{label}</legend>
      {rows.map((r) => (
        <div key={r.key} className={s.row}>
          <input
            className={s.input}
            aria-label={label}
            value={r.teks}
            onChange={(e) => set(rows.map((x) => (x.key === r.key ? { ...x, teks: e.target.value } : x)))}
          />
          <Button variant="ghost" size="sm" aria-label={t("summaryEditor.delete_point", { noun: t(noun), text: r.teks })} onClick={() => set(rows.filter((x) => x.key !== r.key))}>
            <Icon name="trash" size={16} />
          </Button>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={() => set([...rows, { key: ++counter, teks: "", segment_ids: [] }])}>
        <Icon name="plus" size={14} />
        {t(add)}
      </Button>
    </fieldset>
  );
}

/** Penyuntingan rekap: ringkasan, keputusan, tugas, dan pertanyaan. Poin baru tak punya sumber (catatan sendiri);
 *  topik dan sumber poin lama dipertahankan apa adanya. */
export default function SummaryEditor({ content, onSave, onCancel }: Props) {
  const t = useT();
  const [ringkasan, setRingkasan] = useState(content.ringkasan);
  const [decisions, setDecisions] = useState<PointRow[]>(() => withKey(content.keputusan));
  const [tasks, setTasks] = useState<TaskRow[]>(() => withKey(content.action_items));
  const [questions, setQuestions] = useState<PointRow[]>(() => withKey(content.pertanyaan_terbuka));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const points = (rows: PointRow[]): SummaryPoint[] =>
    rows.filter((r) => r.teks.trim()).map((r) => ({ teks: r.teks.trim(), segment_ids: r.segment_ids }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({
        ringkasan: ringkasan.trim(),
        topik: content.topik,
        keputusan: points(decisions),
        action_items: tasks
          .filter((t) => t.teks.trim())
          .map((t) => ({ teks: t.teks.trim(), pic: t.pic?.trim() || null, tenggat: t.tenggat || null, segment_ids: t.segment_ids })),
        pertanyaan_terbuka: points(questions),
        dibuang: 0,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("summaryEditor.save_failed"));
      setBusy(false);
    }
  }

  return (
    <form className={s.form} aria-label={t("summaryEditor.edit_rekap")} onSubmit={submit}>
      <label className={s.field} htmlFor={`${id}-r`}>
        {t("summaryEditor.ringkasan")}
      </label>
      <textarea id={`${id}-r`} className={s.textarea} rows={5} value={ringkasan} onChange={(e) => setRingkasan(e.target.value)} />

      <PointList label={t("summaryEditor.keputusan")} add="summaryEditor.add_decision" noun="summaryEditor.noun_decision" rows={decisions} set={setDecisions} />

      <fieldset className={s.group}>
        <legend>{t("summaryEditor.action_item")}</legend>
        {tasks.map((row) => (
          <div key={row.key} className={`${s.row} ${s.task}`}>
            <input className={s.input} aria-label={t("summaryEditor.tugas")} placeholder={t("summaryEditor.tugas")} value={row.teks} onChange={(e) => setTasks(tasks.map((x) => (x.key === row.key ? { ...x, teks: e.target.value } : x)))} />
            <input className={s.input} aria-label={t("summaryEditor.pic")} placeholder={t("summaryEditor.pic")} value={row.pic ?? ""} onChange={(e) => setTasks(tasks.map((x) => (x.key === row.key ? { ...x, pic: e.target.value } : x)))} />
            <input className={s.input} aria-label={t("summaryEditor.tenggat")} type="date" value={row.tenggat ?? ""} onChange={(e) => setTasks(tasks.map((x) => (x.key === row.key ? { ...x, tenggat: e.target.value } : x)))} />
            <Button variant="ghost" size="sm" aria-label={t("summaryEditor.delete_task", { text: row.teks })} onClick={() => setTasks(tasks.filter((x) => x.key !== row.key))}>
              <Icon name="trash" size={16} />
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setTasks([...tasks, { key: ++counter, teks: "", pic: null, tenggat: null, segment_ids: [] }])}>
          <Icon name="plus" size={14} />
          {t("summaryEditor.tambah_tugas")}
        </Button>
      </fieldset>

      <PointList label={t("summaryEditor.pertanyaan_terbuka")} add="summaryEditor.add_question" noun="summaryEditor.noun_question" rows={questions} set={setQuestions} />

      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t("summaryEditor.batal")}
        </Button>
        <Button type="submit" loading={busy}>
          {t("summaryEditor.simpan_rekap")}
        </Button>
      </div>
    </form>
  );
}
