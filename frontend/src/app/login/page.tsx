import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, parseLocale, translate } from "@/i18n/core";
import LoginContent from "./LoginContent";

export async function generateMetadata(): Promise<Metadata> {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: translate(locale, "login.title") };
}

export default function LoginPage() {
  return <LoginContent />;
}
