"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { PROVIDERS, matchProvider } from "@/lib/llmProviders";
import type { LlmSettingsDto, LlmTestResult, ProvidersMode } from "@/lib/types";
import Button from "./Button";
import ConfirmDialog from "./ConfirmDialog";
import Icon from "./Icon";
import Input from "./Input";
import Select from "./Select";
import Tag from "./Tag";
import s from "./LlmSettings.module.css";
import { useT } from "@/i18n/provider";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; saved: LlmSettingsDto; mode: ProvidersMode };
type Models = { status: "idle" } | { status: "loading" } | { status: "ok"; ids: string[] } | { status: "fail"; detail: string };
type Test = { status: "idle" } | { status: "running" } | { status: "ok"; detail: string } | { status: "fail"; detail: string };

const MASK = "••••••••";

/** Model bahasa untuk rekap dan Comi. Kunci API tidak pernah diisi ulang dari server; kosong berarti "pertahankan". */
export default function LlmSettings() {
  const t = useT();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReason, setConfirmReason] = useState<string | null>(null);
  const [test, setTest] = useState<Test>({ status: "idle" });
  const [testError, setTestError] = useState(false);
  const [models, setModels] = useState<Models>({ status: "idle" });

  const adopt = useCallback((saved: LlmSettingsDto, mode: ProvidersMode) => {
    setLoad({ status: "ready", saved, mode });
    setUrl(saved.base_url);
    setModel(saved.model);
    setKey("");
    setClearKey(false);
  }, []);

  const fetchSettings = useCallback(() => {
    setLoad({ status: "loading" });
    apiFetch<{ llm: LlmSettingsDto; providers_mode?: ProvidersMode }>("/admin/settings")
      .then((r) => adopt(r.llm, r.providers_mode ?? "real"))
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setLoad({ status: "error" });
      });
  }, [adopt]);

  useEffect(fetchSettings, [fetchSettings]);

  if (load.status === "loading") {
    return (
      <p className={s.muted} role="status">
        {t("llmSettings.memuat_pengaturan")}
      </p>
    );
  }
  if (load.status === "error") {
    return (
      <div role="alert">
        <p className={s.muted}>{t("llmSettings.tidak_bisa_memuat_pengaturan")}</p>
        <Button variant="ghost" onClick={fetchSettings}>
          {t("llmSettings.coba_lagi")}
        </Button>
      </div>
    );
  }

  const { saved, mode } = load;
  const addressChanged = url !== saved.base_url;
  const dirty = addressChanged || model !== saved.model || key !== "" || clearKey;
  const canSave = dirty && url.trim() !== "" && model.trim() !== "" && !saving;
  const provider = matchProvider(url);

  // Setiap perubahan mengosongkan hasil tes dan catatan "Tersimpan" lama: keduanya tidak lagi berlaku.
  const edited = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setTest({ status: "idle" });
    setTestError(false);
    setJustSaved(false);
    setModels({ status: "idle" });
  };

  async function save(confirmExternal: boolean) {
    setSaving(true);
    setError(null);
    setConfirmReason(null);
    try {
      const res = await apiFetch<{ llm: LlmSettingsDto }>("/admin/settings", {
        method: "PUT",
        json: { llm: { base_url: url.trim(), model: model.trim(), api_key: clearKey ? "" : key !== "" ? key : null, confirm_external: confirmExternal } },
      });
      adopt(res.llm, mode);
      setJustSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && !confirmExternal) setConfirmReason(e.detail);
      else if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof ApiError ? e.detail : t("llmSettings.save_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function loadModels() {
    setModels({ status: "loading" });
    try {
      const r = await apiFetch<{ models: string[] }>("/admin/llm/models", { method: "POST", json: { base_url: url.trim(), api_key: clearKey ? "" : key !== "" ? key : null } });
      setModels({ status: "ok", ids: r.models });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      setModels({ status: "fail", detail: e instanceof ApiError ? e.detail : t("llmSettings.models_failed") });
    }
  }

  async function runTest() {
    setTest({ status: "running" });
    setTestError(false);
    try {
      const r = await apiFetch<LlmTestResult>("/admin/llm/test", { method: "POST" });
      setTest(r.ok ? { status: "ok", detail: r.detail } : { status: "fail", detail: r.detail });
    } catch (e) {
      setTest({ status: "idle" });
      if (!(e instanceof ApiError && e.status === 401)) setTestError(true);
    }
  }

  return (
    <section aria-labelledby="llm-judul" className={s.section}>
      <h2 id="llm-judul" className={s.heading}>
        {t("llmSettings.model_bahasa_rekap_dan_comi")}
      </h2>
      <p className={s.sub}>{t("llmSettings.endpoint_yang_kompatibel_dengan_openai")}</p>
      {mode === "demo" && (
        <p className={s.lock} role="note" aria-label={t("llmSettings.demo_title")}>
          <Icon name="alert" size={18} />
          <span>{t("llmSettings.demo_note")}</span>
        </p>
      )}

      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) void save(false);
        }}
      >
        <div>
          <Select
            label={t("llmSettings.provider")}
            value={provider?.id ?? ""}
            onChange={(e) => {
              const next = PROVIDERS.find((p) => p.id === e.target.value);
              edited(setUrl)(next ? next.baseUrl : "");
            }}
          >
            <option value="">{t("llmSettings.provider_custom")}</option>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.local ? t("llmSettings.local_suffix", { name: p.name }) : p.name}
              </option>
            ))}
          </Select>
          {provider && (
            <p className={s.note}>
              {provider.docs && (
                <a href={provider.docs} target="_blank" rel="noopener noreferrer">
                  {t("llmSettings.provider_docs", { name: provider.name })}
                </a>
              )}
              {provider.local && <span>{t("llmSettings.local_docker_note")}</span>}
              {provider.id.startsWith("opencode") && <span>{t("llmSettings.opencode_note")}</span>}
            </p>
          )}
        </div>

        <div>
          <Input id="llm-url" label={t("llmSettings.base_url")} value={url} onChange={(e) => edited(setUrl)(e.target.value)} aria-describedby="llm-url-note" spellCheck={false} inputMode="url" />
          {!addressChanged && (
            <p id="llm-url-note" className={s.note}>
              {saved.base_url === "" ? (
                t("llmSettings.not_set")
              ) : saved.is_local ? (
                <>
                  <Tag tone="success">
                    <Icon name="shield" size={12} />
                    {t("llmSettings.jaringan_lokal")}
                  </Tag>
                  {t("llmSettings.transkrip_tidak_keluar_dari_jaringan")}
                </>
              ) : (
                <>
                  <Tag tone="warning">
                    <Icon name="alert" size={12} />
                    {t("llmSettings.di_luar_jaringan_lokal")}
                  </Tag>
                  {t("llmSettings.transkrip_rapat_dikirim_ke_server")}
                </>
              )}
            </p>
          )}
        </div>

        <div className={s.two}>
          <div>
            <Input
              label={t("llmSettings.api_key")}
              type="password"
              autoComplete="off"
              placeholder={saved.has_key && !clearKey && !addressChanged ? MASK : undefined}
              value={key}
              onChange={(e) => {
                edited(setKey)(e.target.value);
                setClearKey(false);
              }}
            />
            {saved.has_key && addressChanged && key === "" && !clearKey && <p className={s.note}>{t("llmSettings.key_other_host")}</p>}
            {saved.has_key && !clearKey && !addressChanged && (
              <Button variant="ghost" size="sm" onClick={() => edited(setClearKey)(true)}>
                {t("llmSettings.hapus_kunci_tersimpan")}
              </Button>
            )}
            {clearKey && (
              <p className={s.note}>
                {t("llmSettings.key_will_delete")}{" "}
                <Button variant="ghost" size="sm" onClick={() => edited(setClearKey)(false)}>
                  {t("llmSettings.batalkan")}
                </Button>
              </p>
            )}
          </div>
          <div>
            <Input label={t("llmSettings.model_id")} value={model} onChange={(e) => edited(setModel)(e.target.value)} spellCheck={false} list="llm-models" help={t("llmSettings.help_model")} />
            <datalist id="llm-models">{models.status === "ok" && models.ids.map((id) => <option key={id} value={id} />)}</datalist>
            <div className={s.note}>
              <Button variant="ghost" size="sm" onClick={() => void loadModels()} disabled={url.trim() === "" || models.status === "loading"}>
                {models.status === "loading" ? t("llmSettings.loading_models") : t("llmSettings.load_models")}
              </Button>
              {models.status === "ok" && <span role="status">{t("llmSettings.models_found", { count: models.ids.length })}</span>}
              {models.status === "fail" && (
                <span className={s.fail} role="alert">
                  {models.detail}
                </span>
              )}
            </div>
          </div>
        </div>

        <p className={s.lock}>
          <Icon name="alert" size={18} />
          <span>{t("llmSettings.jika_base_url_di_luar")}</span>
        </p>

        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}

        <div className={s.test}>
          <Button variant="ghost" onClick={() => void runTest()} disabled={dirty || test.status === "running"}>
            <Icon name="server" size={16} />
            {t("llmSettings.tes_koneksi")}
          </Button>
          {dirty && <span className={s.muted}>{t("llmSettings.simpan_perubahan_dulu_untuk_menguji")}</span>}
          {test.status === "running" && (
            <span className={s.muted} role="status">
              {t("llmSettings.menguji")}
            </span>
          )}
          {test.status === "ok" && (
            <span className={s.ok} role="status">
              <Icon name="tick" size={16} />
              {test.detail}
            </span>
          )}
          {test.status === "fail" && (
            <span className={s.fail} role="alert">
              {test.detail}
            </span>
          )}
          {testError && (
            <span className={s.fail} role="alert">
              {t("llmSettings.tidak_bisa_menjalankan_tes_koneksi")}
            </span>
          )}
        </div>

        <div className={s.actions}>
          {justSaved && !dirty && (
            <span className={s.ok} role="status">
              {t("llmSettings.tersimpan")}
            </span>
          )}
          <Button type="submit" size="lg" disabled={!canSave} loading={saving}>
            {t("llmSettings.simpan_perubahan")}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmReason !== null}
        title={t("llmSettings.kirim_transkrip_ke_luar_jaringan")}
        confirmLabel={t("llmSettings.save_anyway")}
        busy={saving}
        onConfirm={() => void save(true)}
        onCancel={() => setConfirmReason(null)}
      >
        {confirmReason}
      </ConfirmDialog>
    </section>
  );
}
