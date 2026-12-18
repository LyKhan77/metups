"use client";

import { useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import Button from "./Button";
import Dialog from "./Dialog";
import Select from "./Select";
import s from "./MeetingActions.module.css";
import { useT } from "@/i18n/provider";

type Props = { meetingId: number; onClose: () => void; onDone: () => void };

/** Proses ulang dari audio asli dengan bahasa pilihan. Hasil lama diganti setelah transkrip baru siap. */
export default function ReprocessDialog({ meetingId, onClose, onDone }: Props) {
  const t = useT();
  const [language, setLanguage] = useState("");
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/meetings/${meetingId}/reprocess`, { method: "POST", json: { language: language || null, keep_speakers: keep } });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("reprocessDialog.failed"));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={t("reprocessDialog.proses_ulang_rapat_ini")} onClose={onClose}>
      <div className={s.form}>
        <Select label={t("reprocessDialog.bahasa_rekaman")} value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">{t("reprocessDialog.otomatis_deteksi")}</option>
          <option value="id">{t("reprocessDialog.bahasa_indonesia")}</option>
          <option value="en">{t("reprocessDialog.english")}</option>
        </Select>
        <label className={s.check}>
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          {t("reprocessDialog.pertahankan_nama_pembicara_yang_sudah")}
        </label>
        <p className={s.note}>
          {t("reprocessDialog.transkrip_dan_rekap_lama_diganti")}
        </p>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("reprocessDialog.batal")}
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {t("reprocessDialog.proses_ulang")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
