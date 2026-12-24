import i18next, { type i18n } from "i18next";
import { initReactI18next } from "react-i18next";

import enUSCommon from "./locales/en-US/common.json";
import ptBRCommon from "./locales/pt-BR/common.json";

export const SUPPORTED_LOCALES = ["pt-BR", "en-US"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Planning decision (D11): pt-BR is the initial UI language. */
export const DEFAULT_LOCALE: Locale = "pt-BR";

export const resources = {
  "pt-BR": { common: ptBRCommon },
  "en-US": { common: enUSCommon },
} as const;

export type TranslationKey = keyof typeof ptBRCommon;

let instance: i18n | null = null;

/**
 * Initialize (once) and return the shared i18next instance.
 * Safe to call on every app start; later calls return the same instance.
 */
export function initI18n(locale: Locale = DEFAULT_LOCALE): i18n {
  if (instance) {
    return instance;
  }
  instance = i18next.createInstance();
  void instance.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    defaultNS: "common",
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return instance;
}

export async function changeLocale(locale: Locale): Promise<void> {
  await initI18n().changeLanguage(locale);
}

export function isSupportedLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Locale-aware date formatting; stored values stay UTC ISO 8601. */
export function formatDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale).format(value);
}

export function formatPercent(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(value);
}
