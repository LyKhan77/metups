"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import Icon from "./Icon";
import s from "./PrivacyNote.module.css";
import { useT } from "@/i18n/provider";

/** Ke mana data rapat pergi, dari `GET /api/privacy` (tanpa alamat server). Gagal dibaca = tidak menyatakan apa pun, bukan menebak. */
export default function PrivacyNote() {
  const t = useT();
  const [local, setLocal] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<{ llm_is_local: boolean }>("/privacy")
      .then((r) => setLocal(r.llm_is_local))
      .catch(() => setLocal(null));
  }, []);

  if (local === null) return null;
  return (
    <div className={s.note} role="note" aria-label={t("privacyNote.privasi")}>
      <p className={s.visibility}>
        {t("privacyNote.peserta_menentukan_siapa_yang_boleh")}
      </p>
      <div className={s.box}>
        <Icon name="shield" size={18} />
        <p>
          {t("privacyNote.audio_local")}{" "}
          {local ? t("privacyNote.llm_local") : t("privacyNote.llm_remote")}
        </p>
      </div>
    </div>
  );
}
