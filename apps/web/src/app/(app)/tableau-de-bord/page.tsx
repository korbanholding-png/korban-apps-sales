"use client";

import { useState } from "react";
import { date, isoDay, money, qty } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Summary {
  revenueHt: number; costOfSales: number; grossMargin: number; marginRate: number; charges: number; netProfit: number;
  salesCount: number; chargesByCategory: Array<{ category: string; amount: number }>;
  daily: Array<{ day: string; revenueHt: number; margin: number }>;
}
interface Alert { kind: string; productName: string; siteName: string; quantity?: number; lotNumber?: string; expiryDate?: string }

const PERIODS: Array<[days: number, key: Key]> = [[0, "period.today"], [6, "period.7d"], [29, "period.30d"]];

export default function DashboardPage() {
  const { t, locale } = useI18n();
  const [days, setDays] = useState(6);
  const { data: s, error } = useApi<Summary>(`/reports/summary?from=${isoDay(-days)}&to=${isoDay()}`);
  const { data: alerts } = useApi<Alert[]>("/stock/alerts?days=30");

  // Une barre par jour de la période, y compris les jours sans vente.
  const byDay = new Map(s?.daily.map((d) => [d.day, d.revenueHt]) ?? []);
  const days14 = Array.from({ length: Math.min(days, 13) + 1 }, (_, i) => isoDay(i - Math.min(days, 13)));
  const series = days14.map((day) => ({ day, revenueHt: byDay.get(day) ?? 0 }));
  const max = Math.max(1, ...series.map((d) => d.revenueHt));

  return (
    <>
      <div className="head">
        <h1>{t("nav.dashboard")}</h1>
        <div className="seg" role="group">
          {PERIODS.map(([d, k]) => (
            <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{t(k)}</button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="grid kpis">
        <div className="card kpi">
          <div className="label">{t("dash.revenue")}</div>
          <div className="value num">{s ? money(s.revenueHt, locale) : "…"}</div>
          <div className="sub">{s?.salesCount ?? 0} {t("dash.salesCount")}</div>
        </div>
        <div className="card kpi">
          <div className="label">{t("dash.margin")}</div>
          <div className="value num">{s ? money(s.grossMargin, locale) : "…"}</div>
          <div className="sub">{s?.marginRate ?? 0} % {t("dash.marginRate")}</div>
        </div>
        <div className="card kpi">
          <div className="label">{t("dash.charges")}</div>
          <div className="value num">{s ? money(s.charges, locale) : "…"}</div>
        </div>
        <div className="card kpi accent">
          <div className="label">{t("dash.net")}</div>
          <div className="value num">{s ? money(s.netProfit, locale) : "…"}</div>
        </div>
      </div>
      <div className="grid two">
        <section className="card">
          <h2 style={{ marginBottom: 16 }}>{t("dash.daily")}</h2>
          {s && s.salesCount > 0 ? (
            <div className="bars">
              {series.map((d) => (
                <div className="col" key={d.day} title={`${date(d.day, locale)} · ${money(d.revenueHt, locale)}`}>
                  <small className="num">{d.revenueHt ? `${Math.round(d.revenueHt / 1000)}k` : ""}</small>
                  <div className="bar" style={{ height: `${Math.max(3, (d.revenueHt / max) * 150)}px` }} />
                  <small>{d.day.slice(8)}/{d.day.slice(5, 7)}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">{t("common.empty")}</p>
          )}
          {s && s.chargesByCategory.length > 0 && (
            <>
              <h2 style={{ margin: "20px 0 8px" }}>{t("dash.chargesByCategory")}</h2>
              <table>
                <tbody>
                  {s.chargesByCategory.map((c) => (
                    <tr key={c.category}><td>{c.category}</td><td className="end num">{money(c.amount, locale)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
        <section className="card">
          <h2 style={{ marginBottom: 6 }}>{t("dash.alerts")}</h2>
          {alerts && alerts.length === 0 && <p className="muted">{t("dash.noAlerts")}</p>}
          {alerts?.slice(0, 8).map((a, i) => (
            <div key={i} style={{ display: "flex", gap: 12, padding: "12px 0", borderTop: i ? "1px solid var(--line)" : 0 }}>
              <span className={`badge ${a.kind === "LOW_STOCK" || a.kind === "EXPIRING" ? "warn" : "crit"}`} style={{ flex: "none", alignSelf: "flex-start" }}>
                {t(`alert.${a.kind}` as Key)}
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{a.productName}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {a.siteName}
                  {a.lotNumber ? ` · ${t("stock.lot")} ${a.lotNumber}` : ""}
                  {a.expiryDate ? ` · ${date(a.expiryDate, locale)}` : ""}
                  {a.quantity !== undefined ? ` · ${qty(a.quantity, locale)}` : ""}
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
