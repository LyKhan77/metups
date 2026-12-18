import { en } from "./messages/en";
import { id } from "./messages/id";

export const LOCALES = ["id", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "id";
export const LOCALE_COOKIE = "metups_locale";
/** Nama bahasa selalu ditulis dalam bahasanya sendiri dan tidak diterjemahkan. */
export const LOCALE_NAMES: Record<Locale, string> = { id: "Indonesia", en: "English" };

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type BaseKey<K> = K extends `${infer B}_${PluralSuffix}` ? B : K;
/** Kunci yang boleh dipanggil: kunci kamus Indonesia, bentuk jamaknya diringkas jadi satu kunci. */
export type MessageKey = BaseKey<keyof typeof id>;
export type Params = Record<string, string | number>;
type Dicts = Record<Locale, Record<string, string>>;

const MESSAGES: Dicts = { id, en };

/** Nilai kuki atau profil yang tak dikenal jatuh ke bahasa bawaan, bukan galat. */
export function parseLocale(raw: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(raw ?? "") ? (raw as Locale) : DEFAULT_LOCALE;
}

/** Pilihan bahasa yang pernah dibuat di peramban ini (kuki `metups_locale`); undefined bila belum ada atau isinya tak sah. */
export function readLocaleCookie(cookie: string): Locale | undefined {
  const raw = cookie.split("; ").find((c) => c.startsWith(`${LOCALE_COOKIE}=`))?.slice(LOCALE_COOKIE.length + 1);
  return (LOCALES as readonly string[]).includes(raw ?? "") ? (raw as Locale) : undefined;
}

const rules = new Map<Locale, Intl.PluralRules>();
function pluralForm(locale: Locale, count: number): string {
  if (!rules.has(locale)) rules.set(locale, new Intl.PluralRules(locale));
  return rules.get(locale)!.select(count);
}

/** Teks untuk `key` dalam `locale`; bentuk jamak dipilih dari `params.count`. Kunci yang tak ada di bahasa itu dicari di bahasa bawaan,
 *  lalu ditampilkan apa adanya (tak pernah kosong atau melempar). Nilai disisipkan harfiah. */
export function translate(locale: Locale, key: MessageKey, params?: Params, dicts: Dicts = MESSAGES): string {
  const candidates = typeof params?.count === "number" ? [`${key}_${pluralForm(locale, params.count)}`, `${key}_other`, key] : [key];
  const text = [dicts[locale], dicts[DEFAULT_LOCALE]].flatMap((dict) => candidates.map((c) => dict[c])).find((v) => v !== undefined);
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (params && name in params ? String(params[name]) : whole));
}

// Bahasa yang sedang dipakai untuk kode di luar React (api.ts, lib/*.ts). Provider mengisinya; komponen tetap harus memakai useT()
// agar ikut digambar ulang saat bahasa berganti.
let current: Locale = DEFAULT_LOCALE;
export const currentLocale = () => current;
export const setCurrentLocale = (locale: Locale) => {
  current = locale;
};
export const t = (key: MessageKey, params?: Params) => translate(current, key, params);
