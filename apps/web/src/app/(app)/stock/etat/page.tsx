"use client";

import Link from "next/link";
import { useState } from "react";
import { ExportBar } from "@/components/ExportBar";
import { StockTabs } from "@/components/StockTabs";
import { date, isoDay, money, qty } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface QV { quantity: number; value: number }
interface Row {
  productId: string; sku: string; name: string; unit: string;
  initial: QV; entries: QV; exits: QV;
  final: QV & { averageCost: number; saleValue: number };
  purchasePrice: number; salePrice: number; revenueHt: number;
}
interface Report {
  products: Row[];
  totals: { initialValue: number; entriesValue: number; exitsValue: number; finalValue: number; finalSaleValue: number; revenueHt: number };
}
interface Site { id: string; name: string }

export default function StockReportPage() {
  const { t, locale } = useI18n();
  const [from, setFrom] = useState(`${isoDay().slice(0, 7)}-01`);
  const [to, setTo] = useState(isoDay());
  const [siteId, setSiteId] = useState("");
  const { data: sites } = useApi<Site[]>("/sites");
  const { data, error } = useApi<Report>(`/stock/report?from=${from}&to=${to}${siteId ? `&siteId=${siteId}` : ""}`);
  const rows = data?.products ?? [];
  const tt = data?.totals;
  const q = (n: number) => (n ? qty(n, locale) : "");
  const m = (n: number) => (n ? money(n, locale) : "");
  const siteName = sites?.find((s) => s.id === siteId)?.name ?? t("common.allSites");

  return (
    <>
      <div className="head">
        <h1>{t("rep.title")}</h1>
        <StockTabs />
      </div>
      <div className="row no-print" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "0 1 170px" }}>{t("acc.from")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ flex: "0 1 170px" }}>{t("acc.to")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label style={{ flex: "0 1 220px" }}>{t("common.site")}
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">{t("common.allSites")}</option>
            {sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <ExportBar
          fileName={`etat-stock-${from}-${to}`} title={`${t("rep.title")} ${from} ${to}`} rows={rows}
          columns={[
            { header: t("prod.sku"), value: (r) => r.sku, width: 12 },
            { header: t("prod.name"), value: (r) => r.name, width: 30 },
            { header: `${t("rep.initial")} ${t("rep.qty")}`, value: (r) => r.initial.quantity, numeric: true },
            { header: `${t("rep.initial")} ${t("rep.value")}`, value: (r) => r.initial.value, numeric: true },
            { header: `${t("rep.entries")} ${t("rep.qty")}`, value: (r) => r.entries.quantity, numeric: true },
            { header: `${t("rep.entries")} ${t("rep.value")}`, value: (r) => r.entries.value, numeric: true },
            { header: `${t("rep.exits")} ${t("rep.qty")}`, value: (r) => r.exits.quantity, numeric: true },
            { header: `${t("rep.exits")} ${t("rep.value")}`, value: (r) => r.exits.value, numeric: true },
            { header: `${t("rep.final")} ${t("rep.qty")}`, value: (r) => r.final.quantity, numeric: true },
            { header: t("rep.avgCost"), value: (r) => r.final.averageCost, numeric: true },
            { header: t("rep.purchaseValue"), value: (r) => r.final.value, numeric: true },
            { header: t("rep.saleValue"), value: (r) => r.final.saleValue, numeric: true },
            { header: t("rep.revenue"), value: (r) => r.revenueHt, numeric: true },
          ]}
        />
      </div>
      <div className="print-only">{t("rep.title")} · {siteName} · {date(from, locale)} – {date(to, locale)}</div>
      {error && <p className="error">{error}</p>}
      {tt && (
        <div className="grid kpis">
          <div className="card kpi"><div className="label">{t("rep.initial")}</div><div className="value num">{money(tt.initialValue, locale)}</div></div>
          <div className="card kpi"><div className="label">{t("rep.entries")} / {t("rep.exits")}</div><div className="value num" style={{ fontSize: 20 }}>+{money(tt.entriesValue, locale)}</div><div className="sub num">−{money(tt.exitsValue, locale)}</div></div>
          <div className="card kpi final"><div className="label">{t("rep.final")} · {t("rep.purchaseValue")}</div><div className="value num">{money(tt.finalValue, locale)}</div></div>
          <div className="card kpi final"><div className="label">{t("rep.final")} · {t("rep.saleValue")}</div><div className="value num">{money(tt.finalSaleValue, locale)}</div><div className="sub">{t("rep.potentialMargin")} {money(tt.finalSaleValue - tt.finalValue, locale)}</div></div>
        </div>
      )}
      <section className="card">
        <div style={{ overflowX: "auto" }}>
          <table style={{ fontSize: 13.5 }}>
            <thead>
              <tr>
                <th rowSpan={2}>{t("prod.name")}</th>
                <th colSpan={2} style={{ textAlign: "center" }}>{t("rep.initial")}</th>
                <th colSpan={2} style={{ textAlign: "center" }}>{t("rep.entries")}</th>
                <th colSpan={2} style={{ textAlign: "center" }}>{t("rep.exits")}</th>
                <th colSpan={3} className="col-final" style={{ textAlign: "center" }}>{t("rep.final")}</th>
                <th rowSpan={2} className="end">{t("rep.revenue")}</th>
              </tr>
              <tr>
                {["rep.qty", "rep.value", "rep.qty", "rep.value", "rep.qty", "rep.value", "rep.qty", "rep.purchaseValue", "rep.saleValue"].map((k, i) => (
                  <th key={i} className={i >= 6 ? "end col-final" : "end"}>{t(k as "rep.qty")}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.productId}>
                  <td><Link href={`/stock/fiche/${r.productId}?from=${from}&to=${to}${siteId ? `&siteId=${siteId}` : ""}`}><strong>{r.name}</strong></Link> <span className="muted num">{r.sku}</span></td>
                  <td className="end num">{q(r.initial.quantity)}</td>
                  <td className="end num">{m(r.initial.value)}</td>
                  <td className="end num">{q(r.entries.quantity)}</td>
                  <td className="end num">{m(r.entries.value)}</td>
                  <td className="end num">{q(r.exits.quantity)}</td>
                  <td className="end num">{m(r.exits.value)}</td>
                  <td className="end num col-final"><strong>{qty(r.final.quantity, locale)}</strong></td>
                  <td className="end num col-final">{money(r.final.value, locale)}</td>
                  <td className="end num col-final">{money(r.final.saleValue, locale)}</td>
                  <td className="end num">{m(r.revenueHt)}</td>
                </tr>
              ))}
            </tbody>
            {tt && (
              <tfoot>
                <tr style={{ background: "var(--indigo-soft)" }}>
                  <td><strong>{t("common.total")}</strong></td>
                  <td /><td className="end num"><strong>{money(tt.initialValue, locale)}</strong></td>
                  <td /><td className="end num"><strong>{money(tt.entriesValue, locale)}</strong></td>
                  <td /><td className="end num"><strong>{money(tt.exitsValue, locale)}</strong></td>
                  <td className="col-final" /><td className="end num col-final"><strong>{money(tt.finalValue, locale)}</strong></td>
                  <td className="end num col-final"><strong>{money(tt.finalSaleValue, locale)}</strong></td>
                  <td className="end num"><strong>{money(tt.revenueHt, locale)}</strong></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>{t("rep.note")}</p>
      </section>
    </>
  );
}
