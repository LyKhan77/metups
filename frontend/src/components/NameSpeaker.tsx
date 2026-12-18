"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { clusterKind, localizeSpeaker } from "@/lib/clusters";
import type { ClusterDto } from "@/lib/types";
import Button from "./Button";
import Input from "./Input";
import s from "./NameSpeaker.module.css";
import { useT } from "@/i18n/provider";

export type ClusterPatch = { user_id: number | null; label: string | null };

type Props = {
  cluster: ClusterDto;
  members: { id: number; name: string }[];
  onSave: (patch: ClusterPatch) => Promise<void>;
  onClose: () => void;
};

const OTHER = "other";

/** Dialog "Siapa pembicara ini?": pilih salah satu peserta rapat, atau beri nama bebas untuk orang di luar daftar. */
export default function NameSpeaker({ cluster, members, onSave, onClose }: Props) {
  const t = useT();
  const kind = clusterKind(cluster);
  const [choice, setChoice] = useState<string>(
    cluster.user_id !== null ? String(cluster.user_id) : kind === "named" ? OTHER : "",
  );
  const [free, setFree] = useState(kind === "named" ? cluster.label : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const patch: ClusterPatch | null =
    choice === OTHER ? (free.trim() ? { user_id: null, label: free.trim() } : null) : choice ? { user_id: Number(choice), label: null } : null;

  async function submit(body: ClusterPatch) {
    setBusy(true);
    setError(null);
    try {
      await onSave(body);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : t("nameSpeaker.save_failed"));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby={titleId} onCancel={(e) => (e.preventDefault(), onClose())}>
      <h2 id={titleId} className={s.title}>
        {t("nameSpeaker.siapa_pembicara_ini")}
      </h2>
      <p className={s.sub}>{localizeSpeaker(cluster.label)}. {t("nameSpeaker.scope_note")}</p>
      <div className={s.options} role="radiogroup" aria-label={t("nameSpeaker.pilih_orang")}>
        {members.map((m) => (
          <label key={m.id} className={s.option}>
            <input type="radio" name="speaker" checked={choice === String(m.id)} onChange={() => setChoice(String(m.id))} />
            <span>{m.name}</span>
          </label>
        ))}
        <label className={s.option}>
          <input type="radio" name="speaker" checked={choice === OTHER} onChange={() => setChoice(OTHER)} />
          <span>{t("nameSpeaker.orang_lain_bukan_peserta")}</span>
        </label>
      </div>
      {choice === OTHER && (
        <div className={s.free}>
          <Input label={t("nameSpeaker.nama")} value={free} maxLength={80} onChange={(e) => setFree(e.target.value)} autoFocus />
        </div>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        {cluster.user_id !== null && (
          <Button variant="ghost" className={s.release} disabled={busy} onClick={() => void submit({ user_id: null, label: null })}>
            {t("nameSpeaker.lepas_nama")}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          {t("nameSpeaker.batal")}
        </Button>
        <Button disabled={!patch} loading={busy} onClick={() => patch && void submit(patch)}>
          {t("nameSpeaker.simpan")}
        </Button>
      </div>
    </dialog>
  );
}
