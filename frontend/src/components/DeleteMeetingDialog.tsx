"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import type { MeetingSummary } from "@/lib/types";
import ConfirmDialog from "./ConfirmDialog";
import Input from "./Input";
import s from "./MeetingActions.module.css";
import { useT } from "@/i18n/provider";

type Props = { meeting: MeetingSummary; taskCount: number; onClose: () => void; onDeleted: () => void };

/** Hapus permanen. Rapat yang masih `uploading` (rekaman terputus) cukup dikonfirmasi; yang lain wajib mengetik judulnya persis. */
export default function DeleteMeetingDialog({ meeting, taskCount, onClose, onDeleted }: Props) {
  const t = useT();
  const interrupted = meeting.status === "uploading";
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/meetings/${meeting.id}`, { method: "DELETE", json: interrupted ? {} : { confirm_title: typed.trim() } });
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("deleteMeetingDialog.failed"));
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title={interrupted ? t("deleteMeetingDialog.title_interrupted") : t("deleteMeetingDialog.title_delete", { title: meeting.title })}
      confirmLabel={interrupted ? t("deleteMeetingDialog.confirm_discard") : t("deleteMeetingDialog.confirm_delete")}
      busy={busy}
      confirmDisabled={!interrupted && typed.trim() !== meeting.title}
      onConfirm={() => void submit()}
      onCancel={onClose}
    >
      {interrupted ? (
        <p>{t("deleteMeetingDialog.rekaman_rapat_ini_belum_selesai")}</p>
      ) : (
        <div className={s.form}>
          <p>
            {taskCount > 0 ? t("deleteMeetingDialog.body_tasks", { count: taskCount }) : t("deleteMeetingDialog.body_plain")} {t("deleteMeetingDialog.body_tail")}
          </p>
          <Input label={t("deleteMeetingDialog.ketik_judul_rapat_untuk_mengonfirmasi")} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </div>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
