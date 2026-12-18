"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { HealthDto } from "@/lib/types";
import Button from "./Button";
import ConfirmDialog from "./ConfirmDialog";
import Progress from "./Progress";
import Select from "./Select";
import Tag from "./Tag";
import s from "./RetentionSettings.module.css";
import { currentLocale, t } from "@/i18n/core";
import { useT } from "@/i18n/provider";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; saved: number | null };
type Disk = { status: "loading" } | { status: "error" } | { status: "ready"; health: HealthDto };

const PRESETS = [30, 90, 180];
const WORKER_ALIVE_MS = 120_000;

const toChoice = (days: number | null) => (days === null ? "forever" : days === 0 ? "now" : String(days));
const fromChoice = (choice: string): number | null => (choice === "forever" ? null : choice === "now" ? 0 : Number(choice));
const rank = (days: number | null) => (days === null ? Infinity : days);
const label = (choice: string) => (choice === "forever" ? t("retentionSettings.simpan_selamanya") : choice === "now" ? t("retentionSettings.delete_now") : t("retentionSettings.delete_after", { days: choice }));

/** Pilihan tampil: tiga batas bawaan, lalu "selamanya" dan "segera"; batas lain yang diatur lewat API ikut tampil agar tak berbohong. */
const choicesFor = (saved: number | null): string[] => {
  const days = new Set(PRESETS);
  if (saved !== null && saved > 0) days.add(saved);
  return [...[...days].sort((a, b) => a - b).map(String), "forever", "now"];
};

function gb(n: number): string {
  return n.toLocaleString(currentLocale() === "id" ? "id-ID" : "en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

function sinceText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes < 60 ? t("retentionSettings.since_minutes", { count: minutes }) : t("retentionSettings.since_hours", { count: Math.round(minutes / 60) });
}

function WorkerRow({ seen }: { seen: string | null }) {
  const t = useT();
  if (!seen) return <Tag tone="warning">{t("retentionSettings.pemroses_rapat_belum_pernah_terlihat")}</Tag>;
  const age = Date.now() - Date.parse(seen);
  return age <= WORKER_ALIVE_MS ? <Tag tone="success">{t("retentionSettings.pemroses_rapat_aktif")}</Tag> : <Tag tone="warning">{t("retentionSettings.worker_unseen", { since: sinceText(age) })}</Tag>;
}

/** Retensi audio asli dan keadaan penyimpanan. Transkrip, rekap, dan voice print tak ikut dihapus oleh retensi. */
export default function RetentionSettings() {
  const t = useT();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [disk, setDisk] = useState<Disk>({ status: "loading" });
  const [choice, setChoice] = useState("90");
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const fetchSettings = useCallback(() => {
    setLoad({ status: "loading" });
    apiFetch<{ retention: { audio_days: number | null } }>("/admin/settings")
      .then((r) => {
        setLoad({ status: "ready", saved: r.retention.audio_days });
        setChoice(toChoice(r.retention.audio_days));
      })
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setLoad({ status: "error" });
      });
  }, []);

  useEffect(() => {
    fetchSettings();
    apiFetch<HealthDto>("/admin/health")
      .then((health) => setDisk({ status: "ready", health }))
      .catch(() => setDisk({ status: "error" }));
  }, [fetchSettings]);

  if (load.status === "loading") {
    return (
      <p className={s.muted} role="status">
        {t("retentionSettings.memuat_pengaturan_penyimpanan")}
      </p>
    );
  }
  if (load.status === "error") {
    return (
      <div role="alert">
        <p className={s.muted}>{t("retentionSettings.tidak_bisa_memuat_pengaturan_penyimpanan")}</p>
        <Button variant="ghost" onClick={fetchSettings}>
          {t("retentionSettings.coba_lagi")}
        </Button>
      </div>
    );
  }

  const { saved } = load;
  const next = fromChoice(choice);
  const changed = next !== saved;
  const shortens = rank(next) < rank(saved);

  async function save() {
    setConfirming(false);
    setSaving(true);
    setError(null);
    try {
      const r = await apiFetch<{ retention: { audio_days: number | null } }>("/admin/settings", { method: "PUT", json: { retention: { audio_days: next } } });
      setLoad({ status: "ready", saved: r.retention.audio_days });
      setChoice(toChoice(r.retention.audio_days));
      setJustSaved(true);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof ApiError ? e.detail : t("retentionSettings.save_failed"));
    } finally {
      setSaving(false);
    }
  }

  const pct = disk.status === "ready" && disk.health.disk_total_gb > 0 ? (disk.health.audio_used_bytes / 1e9 / disk.health.disk_total_gb) * 100 : 0;

  return (
    <section aria-labelledby="retensi-judul" className={s.section}>
      <h2 id="retensi-judul" className={s.heading}>
        {t("retentionSettings.retensi")}
      </h2>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed || saving) return;
          if (shortens) setConfirming(true);
          else void save();
        }}
      >
        <Select
          label={t("retentionSettings.audio_asli")}
          value={choice}
          help={t("retentionSettings.help_no_audio")}
          onChange={(e) => {
            setChoice(e.target.value);
            setJustSaved(false);
            setError(null);
          }}
        >
          {choicesFor(saved).map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </Select>

        <div className={s.rows}>
          <div className={s.row}>
            <span className={s.k}>{t("retentionSettings.transkrip_dan_rekap")}</span>
            <span className={s.v}>{t("retentionSettings.simpan_selamanya")}</span>
          </div>
          <div className={s.row}>
            <span className={s.k}>{t("retentionSettings.voice_print")}</span>
            <span className={s.v}>{t("retentionSettings.sampai_anggota_menghapusnya")}</span>
          </div>
        </div>

        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          {justSaved && !changed && (
            <span className={s.ok} role="status">
              {t("retentionSettings.tersimpan")}
            </span>
          )}
          <Button type="submit" disabled={!changed || saving} loading={saving}>
            {t("retentionSettings.simpan_retensi")}
          </Button>
        </div>
      </form>

      <div className={s.disk}>
        {disk.status === "ready" ? (
          <>
            <div className={s.diskHead}>
              <span>{t("retentionSettings.ruang_disk_untuk_audio")}</span>
              <span className="num">
                {t("retentionSettings.disk_of", { used: disk.health.audio_used_bytes < 1e9 ? formatBytes(disk.health.audio_used_bytes) : `${gb(disk.health.audio_used_bytes / 1e9)} GB`, total: gb(disk.health.disk_total_gb) })}
              </span>
            </div>
            <Progress value={pct} label={t("retentionSettings.pemakaian_disk")} />
            <p className={s.worker}>
              <WorkerRow seen={disk.health.worker_last_seen} />
            </p>
          </>
        ) : (
          <p className={s.muted}>{disk.status === "loading" ? t("retentionSettings.disk_loading") : t("retentionSettings.disk_failed")}</p>
        )}
      </div>

      <ConfirmDialog open={confirming} title={t("retentionSettings.hapus_audio_lama")} confirmLabel={t("retentionSettings.confirm_label")} busy={saving} onConfirm={() => void save()} onCancel={() => setConfirming(false)}>
        {next === 0
          ? t("retentionSettings.confirm_now")
          : t("retentionSettings.confirm_days", { days: next ?? "" })}
      </ConfirmDialog>
    </section>
  );
}
