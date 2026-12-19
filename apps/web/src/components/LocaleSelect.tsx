"use client";

import { LOCALES, useI18n, type Locale } from "@/lib/i18n";

export function LocaleSelect({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return (
    <select className={className} aria-label="Langue / Language / اللغة" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
      {LOCALES.map((l) => (
        <option key={l.code} value={l.code}>{l.label}</option>
      ))}
    </select>
  );
}
