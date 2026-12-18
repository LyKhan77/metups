"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, setCurrentLocale, translate, type Locale, type MessageKey, type Params } from "./core";

type Ctx = { locale: Locale; setLocale: (next: Locale) => void };

// Tanpa provider (tes komponen tunggal) semuanya berbahasa Indonesia.
const I18nContext = createContext<Ctx>({ locale: DEFAULT_LOCALE, setLocale: () => {} });

const YEAR_S = 365 * 24 * 3600;

/** Kuki bahasa dibaca server pada render pertama (`<html lang>` benar tanpa kedipan). Bukan rahasia, jadi tanpa HttpOnly. */
export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  setCurrentLocale(locale); // sengaja saat render: idempoten, dan kode non-React harus melihatnya sebelum anak-anaknya digambar

  const setLocale = useCallback((next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${YEAR_S}; samesite=lax`;
    document.documentElement.lang = next;
    setCurrentLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useLocale = () => useContext(I18nContext);

/** `const t = useT(); t("kunci", { count: 3 })` */
export function useT(): (key: MessageKey, params?: Params) => string {
  const { locale } = useContext(I18nContext);
  return useCallback((key, params) => translate(locale, key, params), [locale]);
}
