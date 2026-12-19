"use client";

import { useState } from "react";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ExportBar } from "@/components/ExportBar";
import { date, isoDay, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Side { debit: number; credit: number }
interface TrialBalance {
  accounts: Array<{ code: string; label: string; opening: Side; movements: Side; closing: Side }>;
  totals: { opening: Side; movements: Side; closing: Side };
}
interface LedgerLine { date: string; journal: string; number: number; pieceRef: string; account: string; label: string; debit: number; credit: number; balance: number }

const amount = (v: number, locale: "fr" | "en" | "ar") => (v ? money(v, locale) : "");

export default function AccountingPage() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<"balance" | "ledger">("balance");
  const [from, setFrom] = useState(`${isoDay().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(isoDay());
  const [account, setAccount] = useState("411");
  const { data: tb, error: tbError } = useApi<TrialBalance>(tab === "balance" ? `/accounting/trial-balance?from=${from}&to=${to}` : null);
  const { data: ledger, error: lError } = useApi<LedgerLine[]>(tab === "ledger" && account.length >= 2 ? `/accounting/ledger?account=${account}&from=${from}&to=${to}` : null);
  const period = `${date(from, locale)} – ${date(to, locale)}`;
  const balanced = tb && tb.totals.closing.debit === tb.totals.closing.credit && tb.totals.movements.debit === tb.totals.movements.credit;

  return (
    <>
      <div className="head">
        <h1>{t("nav.accounting")}</h1>
        <div className="seg no-print" role="group">
          <button aria-pressed={tab === "balance"} onClick={() => setTab("balance")}>{t("acc.trialBalance")}</button>
          <button aria-pressed={tab === "ledger"} onClick={() => setTab("ledger")}>{t("acc.ledger")}</button>
        </div>
      </div>
      <AccountingTabs />
      <div className="row no-print" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "0 1 180px" }}>{t("acc.from")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ flex: "0 1 180px" }}>{t("acc.to")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {tab === "ledger" && <label style={{ flex: "0 1 260px" }}>{t("acc.chooseAccount")}<input value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" /></label>}
        <span style={{ flex: 1 }} />
        {tab === "balance" && tb && (
          <ExportBar
            fileName={`balance-${from}-${to}`} title={`${t("acc.trialBalance")} ${from} ${to}`} rows={[...tb.accounts, { code: t("common.total"), label: "", ...tb.totals }]}
            columns={[
              { header: t("acc.account"), value: (a) => a.code, width: 10 },
              { header: t("common.label"), value: (a) => a.label, width: 34 },
              { header: `${t("acc.opening")} ${t("acc.debit")}`, value: (a) => a.opening.debit, numeric: true },
              { header: `${t("acc.opening")} ${t("acc.credit")}`, value: (a) => a.opening.credit, numeric: true },
              { header: `${t("acc.movements")} ${t("acc.debit")}`, value: (a) => a.movements.debit, numeric: true },
              { header: `${t("acc.movements")} ${t("acc.credit")}`, value: (a) => a.movements.credit, numeric: true },
              { header: `${t("acc.closing")} ${t("acc.debit")}`, value: (a) => a.closing.debit, numeric: true },
              { header: `${t("acc.closing")} ${t("acc.credit")}`, value: (a) => a.closing.credit, numeric: true },
            ]}
          />
        )}
        {tab === "ledger" && ledger && (
          <ExportBar
            fileName={`grand-livre-${account}-${from}-${to}`} title={`${t("acc.ledger")} ${account}`} rows={ledger}
            columns={[
              { header: t("common.date"), value: (l) => l.date, width: 12 },
              { header: t("acc.journal"), value: (l) => `${l.journal} ${l.number}`, width: 10 },
              { header: t("acc.piece"), value: (l) => l.pieceRef, width: 18 },
              { header: t("acc.account"), value: (l) => l.account, width: 10 },
              { header: t("common.label"), value: (l) => l.label, width: 36 },
              { header: t("acc.debit"), value: (l) => l.debit, numeric: true },
              { header: t("acc.credit"), value: (l) => l.credit, numeric: true },
              { header: t("acc.balance"), value: (l) => l.balance, numeric: true },
            ]}
          />
        )}
      </div>

      {tab === "balance" && (
        <section className="card">
          <div className="head" style={{ marginBottom: 12 }}>
            <h2>{t("acc.trialBalance")} · <span className="muted num" style={{ fontWeight: 500 }}>{period}</span></h2>
            {tb && <span className={`badge ${balanced ? "ok" : "crit"}`}>{balanced ? t("acc.balanced") : t("acc.unbalanced")}</span>}
          </div>
          {tbError && <p className="error">{tbError}</p>}
          <div style={{ overflowX: "auto" }}>
            <table style={{ fontSize: 14 }}>
              <thead>
                <tr>
                  <th rowSpan={2}>{t("acc.account")}</th><th rowSpan={2}>{t("common.label")}</th>
                  <th colSpan={2} style={{ textAlign: "center" }}>{t("acc.opening")}</th>
                  <th colSpan={2} style={{ textAlign: "center" }}>{t("acc.movements")}</th>
                  <th colSpan={2} style={{ textAlign: "center" }}>{t("acc.closing")}</th>
                </tr>
                <tr>{[0, 1, 2].flatMap((i) => [<th key={`d${i}`} className="end">{t("acc.debit")}</th>, <th key={`c${i}`} className="end">{t("acc.credit")}</th>])}</tr>
              </thead>
              <tbody>
                {tb?.accounts.map((a) => (
                  <tr key={a.code}>
                    <td className="num"><strong>{a.code}</strong></td>
                    <td>{a.label}</td>
                    {[a.opening, a.movements, a.closing].flatMap((s, i) => [
                      <td key={`d${i}`} className="end num">{amount(s.debit, locale)}</td>,
                      <td key={`c${i}`} className="end num">{amount(s.credit, locale)}</td>,
                    ])}
                  </tr>
                ))}
              </tbody>
              {tb && (
                <tfoot>
                  <tr style={{ background: "var(--indigo-soft)" }}>
                    <td colSpan={2}><strong>{t("common.total")}</strong></td>
                    {[tb.totals.opening, tb.totals.movements, tb.totals.closing].flatMap((s, i) => [
                      <td key={`d${i}`} className="end num"><strong>{money(s.debit, locale)}</strong></td>,
                      <td key={`c${i}`} className="end num"><strong>{money(s.credit, locale)}</strong></td>,
                    ])}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}

      {tab === "ledger" && (
        <section className="card">
          <h2 style={{ marginBottom: 12 }}>{t("acc.ledger")} · {account} · <span className="muted num" style={{ fontWeight: 500 }}>{period}</span></h2>
          {lError && <p className="error">{lError}</p>}
          <table style={{ fontSize: 14 }}>
            <thead>
              <tr><th>{t("common.date")}</th><th>{t("acc.journal")}</th><th>{t("acc.piece")}</th><th>{t("acc.account")}</th><th>{t("common.label")}</th><th className="end">{t("acc.debit")}</th><th className="end">{t("acc.credit")}</th><th className="end">{t("acc.balance")}</th></tr>
            </thead>
            <tbody>
              {ledger?.map((l, i) => (
                <tr key={i}>
                  <td className="num">{date(l.date, locale)}</td>
                  <td className="num">{l.journal} {l.number}</td>
                  <td className="num">{l.pieceRef}</td>
                  <td className="num">{l.account}</td>
                  <td>{l.label}</td>
                  <td className="end num">{amount(l.debit, locale)}</td>
                  <td className="end num">{amount(l.credit, locale)}</td>
                  <td className={`end num ${l.balance < 0 ? "neg" : ""}`}>{money(l.balance, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ledger?.length === 0 && <p className="muted">{t("common.empty")}</p>}
        </section>
      )}
    </>
  );
}
