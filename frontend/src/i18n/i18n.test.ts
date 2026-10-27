import { describe, expect, it } from "vitest";
import { catalogs, createTranslator } from "./catalog";
import { formatMessage, pluralCategories } from "./format";
import { detectLocale, fromApiLocale, locales, toApiLocale, type Locale } from "./locales";
import { en } from "./messages/en";
import type { Leaf } from "./types";

function leaves(node: unknown, path = ""): [string, Leaf][] {
  if (typeof node === "string") return [[path, node]];
  const record = node as Record<string, unknown>;
  if (typeof record.other === "string") return [[path, record as unknown as Leaf]];
  return Object.entries(record).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key));
}

const textOf = (leaf: Leaf) => (typeof leaf === "string" ? leaf : Object.values(leaf).join(" "));
const placeholders = (leaf: Leaf) => [...new Set(textOf(leaf).match(/\{\w+\}/g) ?? [])].sort();
const tags = (leaf: Leaf) => [...new Set(textOf(leaf).match(/<\/?\w+>/g) ?? [])].sort();

/** Names that stay in Latin letters in Uzbek Cyrillic, as they do on the products themselves. */
const latinNames = [
  "ATS",
  "HH.uz",
  "Telegram",
  "Google Forms",
  "Google Form",
  "Google",
  "Gmail",
  "LinkedIn",
  "GitHub",
  "UX/UI",
  "UX",
  "QR",
  "Start",
  "B2",
  "/pause",
  "PDF",
  "Word",
  ".docx",
  "JPG",
  "PNG",
  "WEBP",
  "USD",
  "EUR",
  "RUB",
  "Enter",
  "Excel",
  "Email",
  "SMS",
  "DELETE",
  ".pdf",
];

describe("catalogs", () => {
  const source = new Map(leaves(en));

  it.each(locales)("%s has every English key, non-empty, with the same placeholders and tags", (locale) => {
    const own = new Map(leaves(catalogs[locale]));
    expect([...own.keys()].sort()).toEqual([...source.keys()].sort());
    for (const [key, leaf] of own) {
      expect(typeof leaf === "string" ? leaf.trim() : leaf.other.trim(), key).not.toBe("");
      expect(placeholders(leaf), key).toEqual(placeholders(source.get(key)!));
      expect(tags(leaf), key).toEqual(tags(source.get(key)!));
    }
  });

  it.each(locales)("%s plural messages cover the language's plural categories", (locale) => {
    for (const [key, leaf] of leaves(catalogs[locale])) {
      if (typeof leaf === "string") continue;
      for (const category of pluralCategories(locale)) expect(leaf[category as keyof typeof leaf], `${key}.${category}`).toBeTruthy();
    }
  });

  it("Uzbek Cyrillic has no Latin words left untranslated", () => {
    for (const [key, leaf] of leaves(catalogs["uz-Cyrl"])) {
      let text = textOf(leaf)
        .replace(/\{\w+\}/g, "")
        .replace(/<\/?\w+>/g, "");
      for (const name of latinNames) text = text.replaceAll(name, "");
      expect(text, key).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe("formatMessage", () => {
  const forms = { one: "{count} вакансия", few: "{count} вакансии", many: "{count} вакансий", other: "{count} вакансии" };

  it("picks Russian plural forms and formats numbers per locale", () => {
    expect(formatMessage("ru", forms, { count: 1 })).toBe("1 вакансия");
    expect(formatMessage("ru", forms, { count: 3 })).toBe("3 вакансии");
    expect(formatMessage("ru", forms, { count: 1284 })).toBe("1 284 вакансии");
    expect(formatMessage("en", "{n} new", { n: 1284 })).toBe("1,284 new");
  });

  it("leaves a missing parameter visible instead of dropping it", () => {
    expect(formatMessage("en", "Hello, {name}", {})).toBe("Hello, {name}");
  });
});

describe("translator", () => {
  it("translates keys with typed parameters, and codes with a null fallback", () => {
    const t = createTranslator("uz-Latn");
    expect(t.t("language.current", { name: "O‘zbekcha" })).toBe("Til: O‘zbekcha");
    expect(t.tCode("errors", "rate_limited")).toMatch(/Urinishlar/);
    expect(t.tCode("errors", "no_such_code")).toBeNull();
    expect(t.tCode("errors", "../x")).toBeNull();

    // Compile-time checks: unknown keys and missing parameters do not type-check.
    // @ts-expect-error unknown key
    t.t("nav.nope");
    // @ts-expect-error missing {name}
    t.t("language.current");
  });
});

describe("locales", () => {
  it("maps both Uzbek scripts to the API's uz and keeps the device's script", () => {
    expect(toApiLocale("uz-Cyrl")).toBe("uz");
    expect(fromApiLocale("uz", "uz-Cyrl")).toBe("uz-Cyrl");
    expect(fromApiLocale("uz", "ru")).toBe("uz-Latn");
    expect(fromApiLocale("ru", "uz-Cyrl")).toBe("ru");
  });

  it.each<[string[], Locale | null]>([
    [["uz-Cyrl-UZ"], "uz-Cyrl"],
    [["uz"], "uz-Latn"],
    [["ru-RU", "en"], "ru"],
    [["en-US"], null],
  ])("detects %j as %s", (tags, expected) => {
    expect(detectLocale(tags)).toBe(expected);
  });
});
