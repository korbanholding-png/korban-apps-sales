"use client";

import { useState } from "react";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ExportBar } from "@/components/ExportBar";
import { StatementTable, type StatementLine } from "@/components/Statement";
import { isoDay, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Sheet { at: string; assets: StatementLine[]; liabilities: StatementLine[]; totalAssets: number; totalLiabilities: number; gap: number; warnings: string[] }

export default function BalanceSheetPage() {
  const { t, locale } = useI18n();
  const [at, setAt] = useState(isoDay());
  const { data, error } = useApi<Sheet>(`/accounting/balance-sheet?at=${at}`);

  return (
    <>
      <div className="head"><h1>{t("acc.tabBalanceSheet")}</h1></div>
      <AccountingTabs />
      <div className="row no-print" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "0 1 180px" }}>{t("acc.at")}<input type="date" value={at} onChange={(e) => setAt(e.target.value)} /></label>
        <span style={{ flex: 1 }} />
        {data && (
          <ExportBar
            fileName={`bilan-${at}`} title={`Bilan SYSCOHADA au ${at}`}
            rows={[...data.assets.map((l) => ({ side: "Actif", ...l })), ...data.liabilities.map((l) => ({ side: "Passif", ...l }))]}
            columns={[
              { header: "", value: (l) => l.side, width: 8 },
              { header: "Réf.", value: (l) => l.ref, width: 6 },
              { header: "Libellé", value: (l) => l.label, width: 52 },
              { header: "Montant net (F CFA)", value: (l) => l.amount, numeric: true },
            ]}
          />
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {data && (
        <>
          {data.warnings.map((w) => <p key={w} className="notice" lang="fr">{w}</p>)}
          {data.gap !== 0 && <p className="error">{t("acc.gap")} ({money(data.gap, locale)})</p>}
          <h2 className="print-only" lang="fr">Bilan SYSCOHADA au {at}</h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", alignItems: "start" }}>
            <section className="card"><h2>{t("acc.assets")}</h2><StatementTable lines={data.assets} hideZero /></section>
            <section className="card"><h2>{t("acc.liabilities")}</h2><StatementTable lines={data.liabilities} hideZero /></section>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>{t("acc.officialFr")}</p>
        </>
      )}
    </>
  );
}
