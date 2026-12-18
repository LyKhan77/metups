"use client";

import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useId, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { formatIdle } from "@/lib/dates";
import { formatClock } from "@/lib/format";
import { MeContext } from "@/lib/me";
import type { MeetingSummary } from "@/lib/types";
import AudioSource from "./AudioSource";
import Button from "./Button";
import DeleteMeetingDialog from "./DeleteMeetingDialog";
import Recorder from "./Recorder";
import s from "./RecordingRecovery.module.css";
import { useT } from "@/i18n/provider";

type Stored = { chunks: number; bytes: number; next_chunk: number; missing: number[]; last_received_at: string | null; idle_s: number | null; stored_seconds: number | null };
type View =
  | { kind: "loading" }
  | { kind: "blocked" }
  | { kind: "failed" }
  | { kind: "fresh" }
  | { kind: "active"; stored: Stored }
  | { kind: "interrupted"; stored: Stored }
  | { kind: "continuing"; startAt: number };

/** Potongan yang masuk dalam jendela ini (detik, jam server) berarti rekaman masih berjalan (potongan dikirim tiap ±10 detik); menyentuhnya akan mengakhiri atau menimpanya. */
const LIVE_S = 30;

/**
 * Sumber audio untuk rapat yang belum punya audio. Lebih dulu menanyakan apa yang sudah tersimpan di server: bila ada potongan,
 * rekaman ini terputus dan perekam baru tak boleh dibuka dari nomor 0 (menimpa yang tersimpan); pengguna memilih lanjut, proses
 * yang ada, atau buang. Bila keadaan tersimpan tak terbaca, tak ada yang ditawarkan.
 */
export default function RecordingRecovery({ meeting, reload }: { meeting: MeetingSummary; reload: () => void }) {
  const t = useT();
  const me = useContext(MeContext);
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const titleId = useId();
  const canDiscard = me !== null && (me.role === "admin" || me.id === meeting.created_by);
  // Server menolak peserta lain (403) karena mereka bisa mengakhiri atau menimpa rekaman pembuat; antarmuka tak menawarkan apa pun.
  // Tanpa konteks pengguna (di luar AppShell) tetap ditawarkan; server yang memutuskan.
  const blocked = me !== null && !canDiscard;

  const check = useCallback(() => {
    if (blocked) {
      setView({ kind: "blocked" });
      return;
    }
    setView({ kind: "loading" });
    apiFetch<Stored>(`/meetings/${meeting.id}/recording`)
      .then((stored) => {
        const live = stored.idle_s !== null && stored.idle_s < LIVE_S;
        setView(stored.chunks === 0 ? { kind: "fresh" } : live ? { kind: "active", stored } : { kind: "interrupted", stored });
      })
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setView({ kind: "failed" });
      });
  }, [meeting.id, blocked]);

  useEffect(check, [check]);

  async function processExisting() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/meetings/${meeting.id}/finish`, { method: "POST" });
      reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : t("recordingRecovery.process_failed"));
      setBusy(false);
    }
  }

  if (view.kind === "loading") {
    return (
      <p className={s.note} role="status">
        {t("recordingRecovery.memeriksa_rekaman_yang_tersimpan")}
      </p>
    );
  }
  if (view.kind === "blocked") {
    return <p className={s.note}>{t("recordingRecovery.hanya_pembuat_rapat_atau_admin")}</p>;
  }
  if (view.kind === "active") {
    return (
      <div className={s.panel}>
        <p className={s.text} role="status">
          {t("recordingRecovery.active", { idle: formatIdle(view.stored.idle_s ?? 0) })}
        </p>
        <div className={s.actions}>
          <Button variant="ghost" onClick={check}>
            {t("recordingRecovery.periksa_lagi")}
          </Button>
        </div>
      </div>
    );
  }
  if (view.kind === "failed") {
    return (
      <div className={s.panel}>
        <p className={s.error} role="alert">
          {t("recordingRecovery.tidak_bisa_memeriksa_rekaman_yang")}
        </p>
        <div className={s.actions}>
          <Button variant="ghost" onClick={check}>
            {t("recordingRecovery.coba_lagi")}
          </Button>
        </div>
      </div>
    );
  }
  if (view.kind === "fresh") return <AudioSource meetingId={meeting.id} onDone={reload} />;
  if (view.kind === "continuing") {
    return (
      <div className={s.panel}>
        <p className={s.text}>{t("recordingRecovery.rekaman_baru_ini_disambung_setelah")}</p>
        <Recorder meetingId={meeting.id} startAt={view.startAt} onFinished={reload} />
      </div>
    );
  }

  const { stored } = view;
  const gaps = stored.missing.length > 0;
  const kept = stored.stored_seconds !== null && stored.stored_seconds >= 1 ? t("recordingRecovery.kept_seconds", { time: formatClock(stored.stored_seconds) }) : t("recordingRecovery.kept_first");
  return (
    <section className={s.panel} aria-labelledby={titleId}>
      <h2 id={titleId} className={s.title}>
        {stored.idle_s !== null ? t("recordingRecovery.cut_off_when", { when: formatIdle(stored.idle_s) }) : t("recordingRecovery.cut_off")}
      </h2>
      <p className={s.text}>{t("recordingRecovery.cut_off_text", { kept })}</p>
      {gaps && (
        <p className={s.warn}>
          {t("recordingRecovery.gaps", { list: stored.missing.join(", ") })}
        </p>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        <Button disabled={gaps || busy} onClick={() => setView({ kind: "continuing", startAt: stored.next_chunk })}>
          {t("recordingRecovery.lanjut_merekam")}
        </Button>
        <Button variant="ghost" disabled={gaps} loading={busy} onClick={() => void processExisting()}>
          {t("recordingRecovery.proses_yang_sudah_ada")}
        </Button>
        {canDiscard && (
          <Button variant="ghost" disabled={busy} onClick={() => setDiscarding(true)}>
            {t("recordingRecovery.buang")}
          </Button>
        )}
      </div>
      {discarding && <DeleteMeetingDialog meeting={meeting} taskCount={0} onClose={() => setDiscarding(false)} onDeleted={() => router.push("/meetings")} />}
    </section>
  );
}
