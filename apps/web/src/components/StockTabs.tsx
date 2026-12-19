"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";

/** Bascule entre les niveaux actuels et l'état du stock sur une période. */
export function StockTabs() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <div className="seg no-print" role="group">
      <Link href="/stock"><button aria-pressed={path === "/stock"}>{t("rep.levels")}</button></Link>
      <Link href="/stock/etat"><button aria-pressed={path.startsWith("/stock/etat") || path.startsWith("/stock/fiche")}>{t("rep.title")}</button></Link>
      <Link href="/stock/reappro"><button aria-pressed={path === "/stock/reappro"}>{t("ro.title")}</button></Link>
    </div>
  );
}
