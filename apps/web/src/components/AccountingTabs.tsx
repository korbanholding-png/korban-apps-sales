"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";

/** Navigation entre la balance, le compte de résultat, le bilan et les clôtures. */
export function AccountingTabs() {
  const { t } = useI18n();
  const path = usePathname();
  const tabs = [
    ["/comptabilite", t("acc.tabJournals")],
    ["/comptabilite/resultat", t("acc.tabIncome")],
    ["/comptabilite/bilan", t("acc.tabBalanceSheet")],
    ["/comptabilite/clotures", t("acc.tabClosings")],
  ] as const;
  return (
    <nav className="seg no-print" style={{ marginBottom: 16, alignSelf: "flex-start" }}>
      {tabs.map(([href, label]) => (
        <Link key={href} href={href}><button aria-pressed={path === href}>{label}</button></Link>
      ))}
    </nav>
  );
}
