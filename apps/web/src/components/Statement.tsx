"use client";

import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export interface StatementLine { ref: string; label: string; amount: number; total?: boolean; sign?: 1 | -1 }

/** Tableau d'un état SYSCOHADA : références, libellés officiels (en français), montants ; totaux mis en valeur. */
export function StatementTable({ lines, hideZero }: { lines: StatementLine[]; hideZero?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <table>
      <thead><tr><th style={{ width: 60 }}>{t("acc.ref")}</th><th>{t("common.label")}</th><th className="end">{t("acc.netAmount")}</th></tr></thead>
      <tbody>
        {lines.filter((l) => l.total || !hideZero || l.amount !== 0).map((l) => (
          <tr key={l.ref} className={l.total ? "stmt-total" : undefined}>
            <td className="num muted">{l.ref}</td>
            <td lang="fr">{l.total ? <strong>{l.label}</strong> : l.label}</td>
            <td className={`end num${l.amount < 0 ? " neg" : ""}`}>
              {l.total ? <strong>{money(l.amount, locale)}</strong> : l.amount === 0 ? <span className="muted">—</span> : money(l.amount, locale)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
