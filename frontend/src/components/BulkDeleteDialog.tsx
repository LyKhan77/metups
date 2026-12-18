"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import ConfirmDialog from "./ConfirmDialog";
import Input from "./Input";
import s from "./MeetingActions.module.css";
import { useT } from "@/i18n/provider";

export type BulkDeleteResult = { deleted: number[]; skipped: { id: number; reason: string }[] };

const LISTED = 5;

type Props = { meetings: { id: number; title: string }[]; onClose: () => void; onDone: (result: BulkDeleteResult) => void };

/** Hapus permanen banyak rapat; konfirmasinya mengetik jumlahnya. Server melewati yang bukan milikmu atau sedang diproses dan melaporkannya. */
export default function BulkDeleteDialog({ meetings, onClose, onDone }: Props) {
  const t = useT();
  const count = meetings.length;
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      onDone(await apiFetch<BulkDeleteResult>("/meetings/bulk/delete", { method: "POST", json: { ids: meetings.map((m) => m.id), confirm_count: count } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : t("bulkDeleteDialog.failed"));
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title={t("bulkDeleteDialog.title", { count })}
      confirmLabel={t("bulkDeleteDialog.confirm")}
      busy={busy}
      confirmDisabled={typed.trim() !== String(count)}
      onConfirm={() => void submit()}
      onCancel={onClose}
    >
      <div className={s.form}>
        <ul>
          {meetings.slice(0, LISTED).map((m) => (
            <li key={m.id}>{m.title}</li>
          ))}
          {count > LISTED && <li>{t("bulkDeleteDialog.and_others", { count: count - LISTED })}</li>}
        </ul>
        <p>
          {t("bulkDeleteDialog.rekaman_audio_transkrip_rekap_dan")}
        </p>
        <Input label={t("bulkDeleteDialog.type_count", { count })} value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" autoFocus />
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
