import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, parseLocale } from "@/i18n/core";
import { I18nProvider } from "@/i18n/provider";
import "@/styles/tokens.css";
import "./globals.css";

const DESCRIPTION = {
  id: "Perekam rapat self-hosted dengan rekap berkutipan dan asisten Comi.",
  en: "Self-hosted meeting recorder with cited summaries and the Comi assistant.",
} as const;

export async function generateMetadata(): Promise<Metadata> {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: { default: "Metups", template: "%s · Metups" }, description: DESCRIPTION[locale] };
}

export const viewport: Viewport = { themeColor: "#101012", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale}>
      <body>
        <I18nProvider initialLocale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
