"use client";

import { useContext, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { MeContext } from "@/lib/me";
import type { MeetingSummary } from "@/lib/types";
import Button from "./Button";
import Dialog from "./Dialog";
import Input from "./Input";
import ParticipantPicker, { type DirectoryUser } from "./ParticipantPicker";
import s from "./MeetingActions.module.css";
import { useT } from "@/i18n/provider";

type Props = { meeting: MeetingSummary; onClose: () => void; onSaved: () => void };

/** Ubah judul dan peserta (pembuat atau admin). Pembuat rapat selalu tetap peserta, jadi barisnya terkunci. */
export default function EditMeetingDialog({ meeting, onClose, onSaved }: Props) {
  const t = useT();
  const me = useContext(MeContext);
  const [title, setTitle] = useState(meeting.title);
  const [titleError, setTitleError] = useState<string | undefined>();
  const [participants, setParticipants] = useState<number[]>(meeting.participants.map((p) => p.id));
  const [users, setUsers] = useState<DirectoryUser[] | null>(null);
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DirectoryUser[]>("/users")
      .then(setUsers)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setDirectoryFailed(true);
      });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError(t("editMeetingDialog.title_required"));
      return;
    }
    setTitleError(undefined);
    setBusy(true);
    setError(null);
    try {
      // Tanpa daftar anggota yang termuat, peserta tak dikirim: hanya judul yang berubah.
      await apiFetch(`/meetings/${meeting.id}`, { method: "PATCH", json: { title: title.trim(), ...(users ? { participant_ids: participants } : {}) } });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("editMeetingDialog.failed"));
      setBusy(false);
    }
  }

  return (
    <Dialog open title={t("editMeetingDialog.ubah_judul_dan_peserta")} onClose={onClose}>
      <form className={s.form} onSubmit={submit} noValidate>
        <Input label={t("editMeetingDialog.judul_rapat")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} error={titleError} autoFocus />
        {users ? (
          <ParticipantPicker users={users} meId={meeting.created_by} value={participants} onChange={setParticipants} lockedNote={me?.id === meeting.created_by ? "kamu" : "pembuat"} />
        ) : directoryFailed ? (
          <p className={s.note}>{t("editMeetingDialog.daftar_anggota_tidak_bisa_dimuat")}</p>
        ) : (
          <p className={s.note} role="status">
            {t("editMeetingDialog.memuat_daftar_anggota")}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("editMeetingDialog.batal")}
          </Button>
          <Button type="submit" loading={busy}>
            {t("editMeetingDialog.simpan")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
