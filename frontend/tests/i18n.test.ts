import { DEFAULT_LOCALE, LOCALES, parseLocale, setCurrentLocale, t, translate } from "@/i18n/core";
import { en } from "@/i18n/messages/en";
import { id } from "@/i18n/messages/id";

afterEach(() => setCurrentLocale(DEFAULT_LOCALE));

describe("parseLocale", () => {
  test.each([
    ["id", "id"],
    ["en", "en"],
    ["fr", "id"],
    ["EN", "id"], // kuki yang rusak atau dibuat tangan jatuh ke bahasa bawaan, bukan galat
    ["", "id"],
    [undefined, "id"],
    [null, "id"],
  ])("%j -> %s", (raw, expected) => {
    expect(parseLocale(raw)).toBe(expected);
  });

  test("Indonesian is the default and only these two languages exist", () => {
    expect(DEFAULT_LOCALE).toBe("id");
    expect([...LOCALES]).toEqual(["id", "en"]);
  });
});

describe("translate", () => {
  test("gives the text of the requested language", () => {
    expect(translate("id", "locale.label")).toBe(id["locale.label"]);
    expect(translate("en", "locale.label")).toBe(en["locale.label"]);
    expect(translate("id", "locale.label")).not.toBe(translate("en", "locale.label"));
  });

  // kamus kecil khusus tes: kamus asli tak dikotori kunci tes
  const dicts = {
    id: { greeting: "Halo {name}, selamat datang.", items_other: "{count} item" },
    en: { greeting: "Hello {name}, welcome.", items_one: "{count} item", items_other: "{count} items" },
  };
  const tr = (locale: "id" | "en", key: string, params?: Record<string, string | number>) => translate(locale, key as never, params, dicts);

  test("fills {placeholders} and leaves unknown ones visible instead of printing undefined", () => {
    expect(tr("en", "greeting", { name: "Rani" })).toBe("Hello Rani, welcome.");
    expect(tr("id", "greeting", { name: "Rani" })).toBe("Halo Rani, selamat datang.");
    expect(tr("en", "greeting")).toBe("Hello {name}, welcome.");
  });

  test("English picks the singular and plural form; Indonesian has one form", () => {
    expect(tr("en", "items", { count: 1 })).toBe("1 item");
    expect(tr("en", "items", { count: 0 })).toBe("0 items");
    expect(tr("en", "items", { count: 5 })).toBe("5 items");
    expect(tr("id", "items", { count: 1 })).toBe("1 item");
    expect(tr("id", "items", { count: 5 })).toBe("5 item");
  });

  test("a key missing from the dictionary shows the key, never throws or goes blank", () => {
    expect(translate("en", "tidak.ada" as never)).toBe("tidak.ada");
    expect(tr("en", "tidak.ada")).toBe("tidak.ada");
  });

  test("a value is inserted literally: no markup and no $-patterns are interpreted", () => {
    expect(tr("en", "greeting", { name: "$& <b>x</b>" })).toBe("Hello $& <b>x</b>, welcome.");
  });
});

describe("t (outside React)", () => {
  test("follows the current language", () => {
    expect(t("locale.label")).toBe(id["locale.label"]);
    setCurrentLocale("en");
    expect(t("locale.label")).toBe(en["locale.label"]);
  });
});

describe("dictionaries", () => {
  const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, "");
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const bases = (dict: Record<string, string>) => new Set(Object.keys(dict).map(base));

  test("both languages have exactly the same messages", () => {
    const onlyId = [...bases(id)].filter((k) => !bases(en).has(k));
    const onlyEn = [...bases(en)].filter((k) => !bases(id).has(k));
    expect({ onlyId, onlyEn }).toEqual({ onlyId: [], onlyEn: [] });
  });

  test("no message is empty", () => {
    const empty = [...Object.entries(id), ...Object.entries(en)].filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual([]);
  });

  test("a plural message has _other in both languages and _one in English", () => {
    const plural = [...bases(id)].filter((k) => `${k}_other` in id || `${k}_other` in en);
    const missing = plural.filter((k) => !(`${k}_other` in id && `${k}_other` in en && `${k}_one` in en));
    expect(missing).toEqual([]);
  });

  test("both languages use the same {placeholders} for every message", () => {
    const mismatched = Object.keys(id).filter((k) => k in en && placeholders(id[k as keyof typeof id]).join() !== placeholders(en[k]).join());
    expect(mismatched).toEqual([]);
  });
});

describe("English is really translated", () => {
  // nama diri, istilah teknis, dan nama bahasa yang memang sama di kedua bahasa
  const SAME = new Set<string>([
    "llmSettings.api_key",
    "llmSettings.base_url",
    "llmSettings.model_id",
    "loginForm.email",
    "meetingsToolbar.status",
    "memberTable.admin",
    "memberTable.email",
    "memberTable.status",
    "page_assistant.comi",
    "page_voice.voice_print",
    "reprocessDialog.bahasa_indonesia",
    "reprocessDialog.english",
    "retentionSettings.voice_print",
    "role.admin",
    "asr.col_model",
    "asr.col_status",
    "sidebar.metups",
  ]);

  test("no English message is a copy of the Indonesian one, except the allowed names", () => {
    const untranslated = Object.keys(id).filter((k) => en[k] === (id as Record<string, string>)[k] && !SAME.has(k));
    expect(untranslated).toEqual([]);
  });

  test("the allowlist holds no stale entries", () => {
    const stale = [...SAME].filter((k) => en[k] !== (id as Record<string, string>)[k]);
    expect(stale).toEqual([]);
  });
});
