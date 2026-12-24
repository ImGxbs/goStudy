import { describe, expect, it } from "vitest";

import enUSCommon from "../src/locales/en-US/common.json";
import ptBRCommon from "../src/locales/pt-BR/common.json";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  formatNumber,
  formatPercent,
  initI18n,
  isSupportedLocale,
  resources,
} from "../src/index";

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("i18n resources", () => {
  it("defaults to pt-BR (D11)", () => {
    expect(DEFAULT_LOCALE).toBe("pt-BR");
    expect(SUPPORTED_LOCALES).toEqual(["pt-BR", "en-US"]);
  });

  it("has full key parity between pt-BR and en-US", () => {
    expect(flattenKeys(enUSCommon).sort()).toEqual(flattenKeys(ptBRCommon).sort());
  });

  it("exposes resources for every supported locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(resources[locale].common).toBeDefined();
    }
  });

  it("translates in both locales", async () => {
    const i18n = initI18n("pt-BR");
    expect(i18n.t("tabs.dashboard")).toBe("Início");
    await i18n.changeLanguage("en-US");
    expect(i18n.t("tabs.dashboard")).toBe("Home");
    await i18n.changeLanguage("pt-BR");
  });

  it("has no parenthetical plurals like (s)/(ões) in any value", () => {
    const values = (value: unknown): string[] =>
      typeof value === "string"
        ? [value]
        : Object.values(value as Record<string, unknown>).flatMap(values);
    for (const locale of [ptBRCommon, enUSCommon]) {
      for (const value of values(locale)) {
        expect(value).not.toMatch(/\((s|ões|ns|eis)\)/);
      }
    }
  });

  it("pluralizes for real in pt-BR and en-US (0, 1, 2)", async () => {
    const i18n = initI18n("pt-BR");
    await i18n.changeLanguage("pt-BR");
    // pt-BR Intl selects _one for 0; _zero keeps "0 erros" right.
    expect(i18n.t("slice7.dayPackErrors", { count: 0 })).toBe("0 erros para rever");
    expect(i18n.t("slice7.dayPackErrors", { count: 1 })).toBe("1 erro para rever");
    expect(i18n.t("slice7.dayPackErrors", { count: 2 })).toBe("2 erros para rever");
    expect(i18n.t("discovery.savedQuestions", { count: 1 })).toContain("1 questão salva");
    expect(i18n.t("discovery.savedQuestions", { count: 3 })).toContain("3 questões salvas");
    // Non-count interpolation var + count driving plural selection.
    expect(i18n.t("practice.modes.resultWeakItem", { subject: "Mat", wrong: 1, count: 1 })).toBe(
      "Mat · 1 erro",
    );
    expect(i18n.t("practice.modes.resultWeakItem", { subject: "Mat", wrong: 2, count: 2 })).toBe(
      "Mat · 2 erros",
    );
    // Composed subkeys (multi-number strings).
    expect(i18n.t("slice7.ankiImportedCards", { count: 1 })).toBe("1 cartão importado");
    expect(i18n.t("slice7.ankiImportedSkipped", { count: 2 })).toBe("2 linhas inválidas");
    await i18n.changeLanguage("en-US");
    expect(i18n.t("slice7.dayPackErrors", { count: 0 })).toBe("0 errors to revisit");
    expect(i18n.t("slice7.dayPackErrors", { count: 1 })).toBe("1 error to revisit");
    expect(i18n.t("slice7.dayPackErrors", { count: 2 })).toBe("2 errors to revisit");
    expect(i18n.t("discovery.savedQuestions", { count: 1 })).toContain("1 question saved");
    await i18n.changeLanguage("pt-BR");
  });

  it("validates locale strings", () => {
    expect(isSupportedLocale("pt-BR")).toBe(true);
    expect(isSupportedLocale("es-ES")).toBe(false);
  });

  it("formats numbers per locale", () => {
    expect(formatNumber(1234.5, "pt-BR")).toContain("1.234");
    expect(formatNumber(1234.5, "en-US")).toContain("1,234");
    expect(formatPercent(0.5, "en-US")).toContain("50");
  });
});
