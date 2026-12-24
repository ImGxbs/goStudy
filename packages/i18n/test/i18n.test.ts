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
