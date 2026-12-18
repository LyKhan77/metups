"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Button from "@/components/Button";
import Input from "@/components/Input";
import PrivacyNote from "@/components/PrivacyNote";
import ParticipantPicker, { type DirectoryUser } from "@/components/ParticipantPicker";
import { ApiError, apiFetch } from "@/lib/api";
import { jakartaLocalToIso, nowInJakartaLocal } from "@/lib/dates";
import { useMe } from "@/lib/me";
import type { MeetingSummary } from "@/lib/types";
import s from "./new.module.css";
import { useT } from "@/i18n/provider";

export default function NewMeetingPage() {
  const t = useT();
  const me = useMe();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | undefined>();
  const [startedAt, setStartedAt] = useState(() => nowInJakartaLocal());
  const [participants, setParticipants] = useState<number[]>([me.id]);
  const [users, setUsers] = useState<DirectoryUser[] | null>(null);
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(() => {
    setDirectoryFailed(false);
    apiFetch<DirectoryUser[]>("/users")
      .then(setUsers)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setDirectoryFailed(true);
      });
  }, []);

  useEffect(loadDirectory, [loadDirectory]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError(t("page_meetings_new.title_required"));
      return;
    }
    setTitleError(undefined);
    setBusy(true);
    setError(null);
    try {
      const meeting = await apiFetch<MeetingSummary>("/meetings", {
        method: "POST",
        json: { title: title.trim(), started_at: jakartaLocalToIso(startedAt), participant_ids: participants },
      });
      router.push(`/meetings/${meeting.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("common.generic_error"));
      setBusy(false);
    }
  }

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>{t("page_meetings_new.rapat_baru")}</h1>
        <p className={s.lead}>{t("page_meetings_new.tentukan_judul_waktu_dan_pesertanya")}</p>
      </header>
      <form className={s.layout} onSubmit={submit} noValidate>
        <section className={s.main}>
          <Input
            label={t("page_meetings_new.judul_rapat")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            error={titleError}
            autoFocus
          />
          <Input
            label={t("page_meetings_new.waktu_mulai_wib")}
            type="datetime-local"
            value={startedAt}
            onChange={(e) => setStartedAt(e.target.value)}
            required
          />
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          <div>
            <Button type="submit" size="lg" loading={busy}>
              {t("page_meetings_new.buat_rapat")}
            </Button>
          </div>
        </section>
        <aside aria-label={t("page_meetings_new.peserta")}>
          {users ? (
            <ParticipantPicker users={users} meId={me.id} value={participants} onChange={setParticipants} />
          ) : directoryFailed ? (
            <div className={s.directoryError}>
              <p>{t("page_meetings_new.daftar_anggota_tidak_bisa_dimuat")}</p>
              <Button variant="ghost" size="sm" onClick={loadDirectory}>
                {t("page_meetings_new.coba_lagi")}
              </Button>
            </div>
          ) : (
            <p className={s.loading} role="status">
              {t("page_meetings_new.memuat_anggota")}
            </p>
          )}
          <PrivacyNote />
        </aside>
      </form>
    </div>
  );
}
