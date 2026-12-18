"use client";

import { useContext } from "react";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/i18n/core";
import { useLocale, useT } from "@/i18n/provider";
import { apiFetch } from "@/lib/api";
import { MeContext } from "@/lib/me";
import s from "./LocaleSwitcher.module.css";

/** Pilih bahasa antarmuka. Langsung berlaku di peramban ini; bila sudah masuk, disimpan juga di akun agar ikut ke perangkat lain. */
export default function LocaleSwitcher({ className }: { className?: string }) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const me = useContext(MeContext); // null di halaman masuk

  async function choose(next: Locale) {
    if (next === locale) return;
    setLocale(next);
    if (!me) return;
    try {
      await apiFetch("/me", { method: "PATCH", json: { locale: next } });
    } catch {
      // shortcut: gagal menyimpan ke akun tak diberitahukan; pilihan tetap berlaku di peramban ini dan akun menyusul pada pilihan berikutnya
    }
  }

  return (
    <div role="group" aria-label={t("locale.label")} className={`${s.group} ${className ?? ""}`.trim()}>
      {LOCALES.map((l) => (
        <button key={l} type="button" lang={l} className={s.opt} aria-pressed={l === locale} onClick={() => void choose(l)}>
          {LOCALE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
