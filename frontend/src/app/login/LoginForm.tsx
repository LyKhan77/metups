"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import Button from "@/components/Button";
import Input from "@/components/Input";
import { parseLocale, readLocaleCookie } from "@/i18n/core";
import { useLocale, useT } from "@/i18n/provider";
import { ApiError, apiFetch, setCsrfToken } from "@/lib/api";
import s from "./login.module.css";

type Profile = { csrf_token: string; locale?: string };

/** Hanya jalur di dalam aplikasi ("/x"), bukan "//host" atau URL penuh, agar returnTo tidak jadi open redirect. */
function safeReturnTo(raw: string | null): string {
  return raw && /^\/(?!\/)/.test(raw) ? raw : "/";
}

export default function LoginForm() {
  const t = useT();
  const router = useRouter();
  const { setLocale } = useLocale();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Pilihan bahasa yang sudah dibuat di peramban ini lebih baru daripada akun, jadi disimpan ke akun; tanpa pilihan, bahasa akun dipakai. */
  async function syncLocale(accountLocale: string | undefined) {
    const account = parseLocale(accountLocale);
    const chosen = readLocaleCookie(document.cookie);
    if (chosen && chosen !== account) {
      try {
        await apiFetch("/me", { method: "PATCH", json: { locale: chosen } });
        return;
      } catch {
        // shortcut: gagal menyimpan tak menghalangi masuk; bahasa akun yang dipakai sampai pengguna memilih lagi
      }
    }
    setLocale(account);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me = await apiFetch<Profile>("/auth/login", { method: "POST", json: { email, password } });
      setCsrfToken(me.csrf_token);
      await syncLocale(me.locale);
      const target = safeReturnTo(sessionStorage.getItem("returnTo"));
      sessionStorage.removeItem("returnTo");
      router.push(target);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : t("common.generic_error"));
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <form className={s.form} onSubmit={submit}>
      <Input
        label={t("loginForm.email")}
        type="email"
        autoComplete="username"
        required
        autoFocus
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        invalid={!!error}
      />
      <Input
        label={t("loginForm.kata_sandi")}
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        invalid={!!error}
      />
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" loading={busy} className={s.submit}>
        {t("loginForm.masuk")}
      </Button>
    </form>
  );
}
