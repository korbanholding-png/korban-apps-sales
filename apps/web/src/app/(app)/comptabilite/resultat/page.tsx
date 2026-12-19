"use client";

import { useState } from "react";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ExportBar } from "@/components/ExportBar";
import { StatementTable, type StatementLine } from "@/components/Statement";
import { isoDay, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Income { from: string; to: string; lines: StatementLine[]; net: number; unmapped: number; warnings: string[] }

export default function IncomeStatementPage() {
  const { t, locale } = useI18n();
  const [from, setFrom] = useState(`${isoDay().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(isoDay());
  const { data, error } = useApi<Income>(`/accounting/income-statement?from=${from}&to=${to}`);
  const v = (ref: string) => data?.lines.find((l) => l.ref === ref)?.amount ?? 0;

  return (
    <>
      <div className="head"><h1>{t("acc.tabIncome")}</h1></div>
      <AccountingTabs />
      <div className="row no-print" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "0 1 180px" }}>{t("acc.from")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ flex: "0 1 180px" }}>{t("acc.to")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <span style={{ flex: 1 }} />
        {data && (
          <ExportBar
            fileName={`compte-de-resultat-${from}-${to}`} title={`Compte de résultat SYSCOHADA du ${from} au ${to}`} rows={data.lines}
            columns={[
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
          <div className="grid kpis">
            <div className="card kpi"><div className="label">{t("acc.tabIncome")} · XB</div><div className="value num">{money(v("XB"), locale)}</div><div className="sub" lang="fr">Chiffre d&apos;affaires</div></div>
            <div className="card kpi"><div className="label">XA</div><div className="value num">{money(v("XA"), locale)}</div><div className="sub" lang="fr">Marge commerciale</div></div>
            <div className="card kpi"><div className="label">XD</div><div className="value num">{money(v("XD"), locale)}</div><div className="sub" lang="fr">Excédent brut d&apos;exploitation</div></div>
            <div className="card kpi accent"><div className="label">XI · {t("acc.result")}</div><div className="value num">{money(v("XI"), locale)}</div></div>
          </div>
          {data.warnings.map((w) => <p key={w} className="notice" lang="fr">{w}</p>)}
          {data.unmapped !== 0 && <p className="error">{t("acc.unmapped")} ({money(data.unmapped, locale)})</p>}
          <section className="card">
            <h2 className="print-only" lang="fr">Compte de résultat SYSCOHADA du {from} au {to}</h2>
            <StatementTable lines={data.lines} hideZero />
            <p className="muted" style={{ fontSize: 13 }}>{t("acc.officialFr")}</p>
          </section>
        </>
      )}
    </>
  );
}
