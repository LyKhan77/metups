"use client";

import { useEffect, useId, useRef, useState } from "react";
import Button from "./Button";
import Icon from "./Icon";
import s from "./Composer.module.css";
import { useT } from "@/i18n/provider";

const SUGGESTIONS = ["composer.suggest_1", "composer.suggest_2", "composer.suggest_3"] as const;
const MAX_ROWS = 6;

export const draftStorageKey = (draftKey: string) => `draft:${draftKey}`;

type Props = {
  onSend: (text: string) => void;
  /** Dipanggil saat isi kotak berubah dari kosong ke terisi (true) atau sebaliknya/blur (false). */
  onTyping?: (typing: boolean) => void;
  disabled?: boolean;
  /** Draf disimpan di sessionStorage dengan kunci `draft:<draftKey>`: selamat dari muat ulang dan dari login ulang. */
  draftKey: string;
  /** Mengisi kotak tanpa mengirim (mis. dari ?q=, atau mengembalikan pertanyaan yang gagal). Objek baru = isi ulang, walau teksnya sama. */
  prefill?: { text: string };
};

export default function Composer({ onSend, onTyping, disabled = false, draftKey, prefill }: Props) {
  const t = useT();
  const storageKey = draftStorageKey(draftKey);
  const [value, setValue] = useState(() => (typeof window === "undefined" ? "" : (sessionStorage.getItem(storageKey) ?? "")));
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const update = (next: string) => {
    onTyping?.(next !== "");
    setValue(next);
    if (next) sessionStorage.setItem(storageKey, next);
    else sessionStorage.removeItem(storageKey);
  };

  useEffect(() => {
    if (!prefill?.text) return;
    setValue(prefill.text);
    sessionStorage.setItem(storageKey, prefill.text);
    ref.current?.focus();
  }, [prefill, storageKey]);

  const text = value.trim();
  const rows = Math.min(MAX_ROWS, Math.max(1, value.split("\n").length));

  function submit() {
    if (disabled || !text) return;
    onSend(text);
    setValue(""); // draf di sessionStorage baru dihapus pemanggil setelah server menerima pertanyaan
  }

  return (
    <div className={s.composer}>
      <div className={s.chips}>
        {SUGGESTIONS.map((key) => (
          <button key={key} type="button" className={s.chip} disabled={disabled} onClick={() => (update(t(key)), ref.current?.focus())}>
            {t(key)}
          </button>
        ))}
      </div>
      <div className={s.prompt}>
        <label className={s.sr} htmlFor={id}>
          {t("composer.pertanyaan_untuk_comi")}
        </label>
        <textarea
          id={id}
          ref={ref}
          rows={rows}
          value={value}
          disabled={disabled}
          placeholder={t("composer.tanya_soal_rapat")}
          onChange={(e) => update(e.target.value)}
          onBlur={() => onTyping?.(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className={s.bar}>
          <span className={s.note}>
            <Icon name="shield" size={14} />
            {t("composer.hanya_dari_rapat_yang_kamu")}
          </span>
          <Button size="md" className={s.send} aria-label={t("composer.kirim")} disabled={disabled || !text} onClick={submit}>
            <Icon name="send" size={18} />
          </Button>
        </div>
      </div>
    </div>
  );
}
