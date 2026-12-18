"use client";

import { useCallback, useEffect, useState } from "react";
import { currentLocale } from "@/i18n/core";
import { useT } from "@/i18n/provider";
import { ApiError, apiFetch } from "@/lib/api";
import { formatIdle } from "@/lib/dates";
import type { AsrModelRow, AsrOption, AsrView } from "@/lib/types";
import Button from "./Button";
import Icon from "./Icon";
import Tag from "./Tag";
import s from "./AsrSettings.module.css";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; view: AsrView };

const POLL_MS = 3000;

const num = (n: number, digits = 1) => n.toLocaleString(currentLocale() === "id" ? "id-ID" : "en-US", { maximumFractionDigits: digits });
const gb = (mb: number) => num(mb / 1024);
const size = (mb: number) => (mb >= 1000 ? `${gb(mb)} GB` : `${mb} MB`);

/** Pilih model transkripsi (Whisper): perangkat dilaporkan worker, rekomendasi dihitung dari akurasi dan memori, pilihan akhir tetap di tangan admin. */
export default function AsrSettings() {
  const t = useT();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [pick, setPick] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const adopt = useCallback((view: AsrView, keepPick: boolean) => {
    setLoad({ status: "ready", view });
    setPick((p) => (keepPick && p ? p : (view.selected?.model ?? view.recommended ?? view.effective.model)));
  }, []);

  const fetchView = useCallback(
    (keepPick = false) =>
      apiFetch<AsrView>("/admin/asr")
        .then((v) => adopt(v, keepPick))
        .catch((e: unknown) => {
          if (!(e instanceof ApiError && e.status === 401)) setLoad((l) => (l.status === "ready" ? l : { status: "error" }));
        }),
    [adopt],
  );

  useEffect(() => {
    void fetchView();
  }, [fetchView]);

  const active = load.status === "ready" && load.view.download && ["requested", "downloading"].includes(load.view.download.state);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => void fetchView(true), POLL_MS);
    return () => clearInterval(id);
  }, [active, fetchView]);

  if (load.status === "loading") {
    return (
      <p className={s.muted} role="status">
        {t("asr.loading")}
      </p>
    );
  }
  if (load.status === "error") {
    return (
      <div role="alert">
        <p className={s.muted}>{t("asr.load_failed")}</p>
        <Button variant="ghost" onClick={() => void fetchView()}>
          {t("llmSettings.coba_lagi")}
        </Button>
      </div>
    );
  }

  const { view } = load;
  const hw = view.hardware;
  const download = view.download;
  const busy = !!active;
  const picked = view.models.find((m) => m.id === pick);
  const canSave = pick !== null && pick !== view.selected?.model && !saving;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      adopt(await apiFetch<AsrView>("/admin/asr", { method: "PUT", json: { model: pick } }), true);
      setJustSaved(true);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof ApiError ? e.detail : t("asr.save_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function startDownload(model: string) {
    setError(null);
    try {
      await apiFetch("/admin/asr/download", { method: "POST", json: { model } });
      await fetchView(true);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof ApiError ? e.detail : t("asr.save_failed"));
    }
  }

  const reason = (o: AsrOption) =>
    o.reason_code === "memory"
      ? t(o.device === "cuda" ? "asr.reason_memory_cuda" : "asr.reason_memory_cpu", { need: gb(o.memory_mb), budget: gb(o.budget_mb) })
      : t("asr.reason_speed", { rtf: num(o.rtf ?? 0, 2), cpus: hw?.cpu_count ?? 0 });

  const fitText = (o: AsrOption) =>
    o.device === "cuda" ? t("asr.fit_gpu", { precision: o.compute_type, mem: gb(o.memory_mb) }) : t("asr.fit_cpu", { precision: o.compute_type, rtf: num(o.rtf ?? 0, 2) });

  const statusCell = (m: AsrModelRow) => {
    if (download?.model === m.id && download.state === "requested") return <span className={s.muted}>{t("asr.requested")}</span>;
    if (download?.model === m.id && download.state === "downloading") {
      return <span className={s.muted}>{download.progress_mb ? t("asr.downloading_progress", { done: download.progress_mb, total: m.download_mb }) : t("asr.downloading")}</span>;
    }
    if (m.cached) return <Tag tone="success">{t("asr.cached")}</Tag>;
    return (
      <>
        {download?.model === m.id && download.state === "failed" && (
          <span className={s.fail} role="alert">
            {t("asr.download_failed", { error: download.error ?? "" })}
          </span>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void startDownload(m.id)}>
          {download?.model === m.id && download.state === "failed" ? t("llmSettings.coba_lagi") : t("asr.download", { size: size(m.download_mb) })}
        </Button>
      </>
    );
  };

  return (
    <section aria-labelledby="asr-judul" className={s.section}>
      <h2 id="asr-judul" className={s.heading}>
        {t("asr.title")}
      </h2>
      <p className={s.sub}>{t("asr.sub")}</p>

      {view.providers_mode === "demo" && (
        <p className={s.lock} role="note" aria-label={t("asr.demo_title")}>
          <Icon name="alert" size={18} />
          <span>{t("asr.demo_note")}</span>
        </p>
      )}

      <section className={s.hardware} role="region" aria-label={t("asr.hardware")}>
        {hw === null ? (
          <p className={s.muted}>{t("asr.no_report")}</p>
        ) : (
          <>
            <p>
              <b>{t("asr.cpu", { count: hw.cpu_count })}</b> · {t("asr.ram", { size: gb(hw.ram_total_mb) })}
            </p>
            {hw.gpus.length > 0 ? (
              hw.gpus.map((g) => (
                <p key={g.name}>
                  <span>{t("asr.gpu_line", { name: g.name, size: gb(g.vram_total_mb) })}</span>
                </p>
              ))
            ) : (
              <p>{t("asr.gpu_none")}</p>
            )}
            {view.gpu_note && <p className={s.muted}>{view.gpu_note}</p>}
            {view.in_docker_cpu_only && <p className={s.muted}>{t("asr.docker_gpu_hint")}</p>}
            {view.hardware_at && <p className={s.muted}>{t("asr.reported_at", { when: formatIdle(Math.max(0, (Date.now() - Date.parse(view.hardware_at)) / 1000)) })}</p>}
          </>
        )}
      </section>

      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">{t("asr.col_model")}</th>
            <th scope="col">{t("asr.col_wer")}</th>
            <th scope="col">{t("asr.col_fit")}</th>
            <th scope="col">{t("asr.col_status")}</th>
          </tr>
        </thead>
        <tbody>
          {view.models.map((m) => (
            <tr key={m.id} data-picked={pick === m.id || undefined}>
              <td>
                <label className={s.pick}>
                  <input
                    type="radio"
                    name="asr-model"
                    aria-label={m.id}
                    checked={pick === m.id}
                    onChange={() => {
                      setPick(m.id);
                      setJustSaved(false);
                    }}
                  />
                  <span className={s.name}>{m.id}</span>
                </label>
                <span className={s.tags}>
                  {m.recommended && <Tag tone="success">{t("asr.recommended")}</Tag>}
                  {view.effective.model === m.id && <Tag>{t("asr.in_use")}</Tag>}
                </span>
              </td>
              <td className="num">{`${m.wer_estimated ? "≈" : ""}${num(m.wer_id)}`}</td>
              <td>
                {m.fits === null ? (
                  <span className={s.muted}>{t("asr.fit_unknown")}</span>
                ) : m.fits && m.best ? (
                  <>
                    <Tag tone="success">{t("asr.fits")}</Tag> {fitText(m.best)}
                  </>
                ) : (
                  <>
                    <Tag tone="warning">{t("asr.no_fit")}</Tag>
                    {m.options.map((o) => (
                      <span key={o.device} className={s.reason}>
                        {reason(o)}
                      </span>
                    ))}
                  </>
                )}
              </td>
              <td>{statusCell(m)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={s.legend}>{t("asr.legend")}</p>

      {picked && picked.fits === false && (
        <p className={s.lock} role="alert">
          <Icon name="alert" size={18} />
          <span>{t("asr.not_fit_warning")}</span>
        </p>
      )}
      {error && !download?.error && (
        <p className={s.fail} role="alert">
          {error}
        </p>
      )}

      <div className={s.actions}>
        {justSaved && !canSave && (
          <span className={s.ok} role="status">
            {t("asr.saved")}
          </span>
        )}
        <span className={s.muted}>{t("asr.load_note")}</span>
        <Button size="lg" disabled={!canSave} loading={saving} onClick={() => void save()}>
          {t("asr.use_model")}
        </Button>
      </div>
    </section>
  );
}
