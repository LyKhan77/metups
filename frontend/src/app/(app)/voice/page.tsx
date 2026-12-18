"use client";

import { useCallback, useEffect, useState } from "react";
import Button from "@/components/Button";
import ConfirmDialog from "@/components/ConfirmDialog";
import ConsentBlock from "@/components/ConsentBlock";
import EnrollSteps, { ENROLL_SENTENCES } from "@/components/EnrollSteps";
import Icon from "@/components/Icon";
import Panel from "@/components/Panel";
import Progress from "@/components/Progress";
import Tag from "@/components/Tag";
import { ApiError, apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import s from "./voice.module.css";
import { useT } from "@/i18n/provider";

type VoiceStatus = { enrolled: boolean; consent_at: string | null; sample_count: number };

const EMPTY: (Blob | null)[] = ENROLL_SENTENCES.map(() => null);

export default function VoicePage() {
  const t = useT();
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [samples, setSamples] = useState<(Blob | null)[]>(EMPTY);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    apiFetch<VoiceStatus>("/voice")
      .then(setStatus)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setLoadFailed(true);
      });
  }, []);

  useEffect(load, [load]);

  const recorded = samples.filter(Boolean).length;
  const complete = recorded === ENROLL_SENTENCES.length;

  async function save() {
    setSaving(true);
    setError(null);
    const form = new FormData();
    form.append("consent", "true");
    samples.forEach((blob, i) => form.append("files", blob as Blob, `kalimat-${i + 1}.webm`));
    try {
      setStatus(await apiFetch<VoiceStatus>("/voice/samples", { method: "POST", body: form }));
      setSamples(EMPTY);
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : t("page_voice.save_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await apiFetch("/voice", { method: "DELETE" });
      setStatus({ enrolled: false, consent_at: null, sample_count: 0 });
      setConfirming(false);
    } catch (e) {
      setConfirming(false);
      if (!(e instanceof ApiError && e.status === 401)) setError(t("page_voice.delete_failed"));
    } finally {
      setDeleting(false);
    }
  }

  if (loadFailed || !status) {
    return (
      <div className={s.page}>
        <h1 className={s.title}>{t("page_voice.suara_saya")}</h1>
        {loadFailed ? (
          <div role="alert">
            <p className={s.lead}>{t("page_voice.tidak_bisa_memuat_status_voice")}</p>
            <Button variant="ghost" onClick={load}>
              {t("page_voice.coba_lagi")}
            </Button>
          </div>
        ) : (
          <p className={s.lead} role="status">
            {t("page_voice.memuat")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>{t("page_voice.suara_saya")}</h1>
        <p className={s.lead}>{t("page_voice.daftarkan_suaramu_sekali_supaya_namamu")}</p>
      </header>
      <div className={s.layout}>
        <section>
          <h2 className={s.section}>{t("page_voice.persetujuan")}</h2>
          <ConsentBlock checked={consent} onChange={setConsent} disabled={saving} />
          <h2 className={`${s.section} ${s.gap}`}>{t("page_voice.bacakan_tiga_kalimat")}</h2>
          <EnrollSteps
            samples={samples}
            disabled={saving}
            onSample={(i, blob) => setSamples((prev) => prev.map((x, j) => (j === i ? blob : x)))}
          />
        </section>

        <aside aria-label={t("page_voice.status_voice_print")}>
          <Panel>
            <div className={s.panelHead}>
              <h2 className={s.section}>{t("page_voice.voice_print")}</h2>
              {status.enrolled ? (
                <Tag tone="success">{t("page_voice.tersimpan")}</Tag>
              ) : recorded > 0 ? (
                <Tag tone="warning">{t("page_voice.belum_lengkap")}</Tag>
              ) : (
                <Tag>{t("page_voice.belum_terdaftar")}</Tag>
              )}
            </div>
            <div className={s.progress}>
              <Progress value={(recorded / ENROLL_SENTENCES.length) * 100} label={t("page_voice.kalimat_terekam")} />
            </div>
            <p className={`${s.small} num`}>
              {t("page_voice.progress", { recorded, total: ENROLL_SENTENCES.length })}
            </p>
            {status.enrolled && status.consent_at && (
              <p className={s.hint}>
                {t("page_voice.saved_on", { date: formatDate(status.consent_at) })}
              </p>
            )}
            <p className={s.hint}>
              {t("page_voice.rekam_di_ruangan_tenang_jarak")}
            </p>
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
            <div className={s.buttons}>
              <Button disabled={!consent || !complete} loading={saving} onClick={() => void save()}>
                {t("page_voice.simpan_voice_print")}
              </Button>
              <Button variant="danger" disabled={!status.enrolled} onClick={() => setConfirming(true)}>
                <Icon name="trash" size={16} />
                {t("page_voice.hapus_voice_print")}
              </Button>
            </div>
            <p className={s.help}>{t("page_voice.tombol_hapus_aktif_setelah_voice")}</p>
          </Panel>
        </aside>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t("page_voice.hapus_voice_print_2")}
        confirmLabel={t("page_voice.confirm_delete")}
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      >
        {t("page_voice.namamu_tidak_akan_lagi_muncul")}
      </ConfirmDialog>
    </div>
  );
}
