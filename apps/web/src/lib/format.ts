import type { Locale } from "./i18n";

const tag: Record<Locale, string> = { fr: "fr-CI", en: "en-GB", ar: "ar" };

/**
 * Montant en francs CFA, sans décimales ; chiffres latins pour toutes les langues.
 * Isolé de gauche à droite pour que le signe et le « F » restent à leur place en arabe.
 */
export function money(value: number, locale: Locale = "fr") {
  return `\u2066${new Intl.NumberFormat(tag[locale], { maximumFractionDigits: 0, numberingSystem: "latn" }).format(value)} F\u2069`;
}

export function qty(value: number | string, locale: Locale = "fr") {
  return new Intl.NumberFormat(tag[locale], { maximumFractionDigits: 3, numberingSystem: "latn" }).format(Number(value));
}

export function date(value: string, locale: Locale = "fr") {
  return new Intl.DateTimeFormat(tag[locale], { day: "2-digit", month: "short", year: "numeric", numberingSystem: "latn" }).format(new Date(value));
}

export const isoDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
