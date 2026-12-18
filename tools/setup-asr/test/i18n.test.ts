import { describe, expect, it } from "vitest";
import { detectLang, messages, translator } from "../src/i18n.js";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("messages", () => {
  it("has the same keys in both languages", () => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.id).sort());
  });

  it("uses the same {placeholders} in both languages for every key", () => {
    for (const key of Object.keys(messages.id)) {
      expect(placeholders(messages.en[key as keyof typeof messages.en]), key).toEqual(placeholders(messages.id[key as keyof typeof messages.id]));
    }
  });

  it("has no empty text, and English is not a copy of Indonesian except for names and codes", () => {
    const same = Object.keys(messages.id).filter((k) => messages.id[k as keyof typeof messages.id] === messages.en[k as keyof typeof messages.en]);
    for (const k of Object.keys(messages.id)) expect(messages.id[k as keyof typeof messages.id].trim(), k).not.toBe("");
    expect(same.sort()).toEqual(["col.model", "hw.gpu_item", "lang.en", "lang.id", "lang.title"]);
  });
});

describe("translator", () => {
  it("fills placeholders and keeps unknown ones visible", () => {
    const t = translator("en");
    expect(t("done.env", { model: "small", device: "cpu", compute: "int8" })).toContain("ASR_MODEL=small");
    expect(translator("id")("hw.gpu_item", { name: "RTX" })).toContain("RTX");
    expect(translator("id")("hw.gpu_item", { name: "RTX" })).toContain("{size}");
  });
});

describe("detectLang", () => {
  it("picks Indonesian from the usual locale variables and English otherwise", () => {
    expect(detectLang({ LANG: "id_ID.UTF-8" }, "en-US")).toBe("id");
    expect(detectLang({ LC_ALL: "id" }, "en-US")).toBe("id");
    expect(detectLang({}, "id-ID")).toBe("id");
    expect(detectLang({ LANG: "en_US.UTF-8" }, "id-ID")).toBe("en");
    expect(detectLang({}, "de-DE")).toBe("en");
  });
});
