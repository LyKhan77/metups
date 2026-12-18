"use client";

import LocaleSwitcher from "@/components/LocaleSwitcher";
import LogoMark from "@/components/LogoMark";
import { useT } from "@/i18n/provider";
import LoginForm from "./LoginForm";
import s from "./login.module.css";

/** Isi halaman masuk; terpisah dari page.tsx (komponen server) karena teksnya mengikuti bahasa yang dipilih di peramban. */
export default function LoginContent() {
  const t = useT();
  return (
    <div className={s.frame}>
      <main className={s.canvas}>
        <div className={s.column}>
          <div className={s.brand}>
            <LogoMark size={28} />
            metups
          </div>
          <h1 className={s.greeting}>{t("login.welcome")}</h1>
          <p className={s.lead}>{t("login.lead")}</p>
          <LoginForm />
          <p className={s.note}>{t("login.note")}</p>
          <LocaleSwitcher className={s.locale} />
        </div>
      </main>
    </div>
  );
}
