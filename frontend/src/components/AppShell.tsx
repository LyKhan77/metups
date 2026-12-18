"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { parseLocale } from "@/i18n/core";
import { useLocale } from "@/i18n/provider";
import { ApiError, apiFetch, setCsrfToken } from "@/lib/api";
import { MeContext, type Me } from "@/lib/me";
import { goto } from "@/lib/navigation";
import Sidebar from "./Sidebar";
import s from "./AppShell.module.css";
import { useT } from "@/i18n/provider";

type State = { status: "loading" } | { status: "ready"; me: Me } | { status: "error" };

export default function AppShell({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ status: "loading" });
  const [logoutFailed, setLogoutFailed] = useState(false);
  const { locale, setLocale } = useLocale();

  const load = useCallback(() => {
    setState({ status: "loading" });
    apiFetch<Me>("/me")
      .then((me) => {
        setCsrfToken(me.csrf_token);
        setState({ status: "ready", me });
      })
      .catch((e: unknown) => {
        // 401: apiFetch sudah mengarahkan ke /login; tetap "memuat" sampai halaman berpindah.
        if (!(e instanceof ApiError && e.status === 401)) setState({ status: "error" });
      });
  }, []);

  useEffect(load, [load]);

  // Akun adalah sumber kebenaran bahasa setelah masuk (pilihan di perangkat lain ikut terbawa).
  // Hanya saat akun selesai dimuat: bila efek ini juga bergantung pada `locale`, memilih bahasa lain di pemilih langsung ditarik kembali ke nilai akun yang lama.
  const accountLocale = state.status === "ready" ? parseLocale(state.me.locale) : null;
  const current = useRef(locale);
  current.current = locale;
  useEffect(() => {
    if (accountLocale && accountLocale !== current.current) setLocale(accountLocale);
  }, [accountLocale, setLocale]);

  async function logout() {
    setLogoutFailed(false);
    try {
      await apiFetch("/auth/logout", { method: "POST" });
      setCsrfToken(null);
      goto("/login");
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setLogoutFailed(true);
    }
  }

  if (state.status === "loading") {
    return (
      <div className={s.frame}>
        <div className={s.center} role="status">
          {t("appShell.memuat")}
        </div>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className={s.frame}>
        <div className={s.center} role="alert">
          <p>{t("appShell.tidak_bisa_memuat_akunmu")}</p>
          <button type="button" className={s.retry} onClick={load}>
            {t("appShell.coba_lagi")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <MeContext.Provider value={state.me}>
      <div className={s.app}>
        <Sidebar user={state.me} pathname={pathname} onLogout={logout} />
        <main className={s.main}>
          {logoutFailed && (
            <p className={s.toast} role="alert">
              {t("appShell.gagal_keluar_coba_lagi")}
            </p>
          )}
          {children}
        </main>
      </div>
    </MeContext.Provider>
  );
}
