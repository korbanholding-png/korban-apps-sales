"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { PLAN_NAMES, type LimitKey, type Subscription } from "@/lib/subscription";
import { useApi } from "@/lib/useApi";

const LIMITS: Array<[LimitKey, Key]> = [["users", "sub.users"], ["sites", "sub.sites"], ["products", "sub.products"]];

export default function SubscriptionPage() {
  const { t, locale } = useI18n();
  const { data, error, reload } = useApi<Subscription>("/subscription");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(plan: string) {
    setBusy(true); setFailure(null);
    try {
      await api("/subscription/plan", { body: { plan } });
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const left = data && (data.status === "TRIALING" ? data.trialDaysLeft : data.periodDaysLeft);
  const end = data && (data.status === "TRIALING" ? data.trialEndsAt : data.currentPeriodEnd);
  const limit = (n: number | null) => (n === null ? t("sub.unlimited") : n.toLocaleString(locale));

  return (
    <>
      <div className="head"><h1>{t("sub.title")}</h1></div>
      {error && <p className="error">{error}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {data && (
        <>
          {!data.canWrite && <p className="notice" role="alert">{t("sub.bannerExpired")}</p>}
          <div className="grid kpis">
            <div className="card kpi accent">
              <div className="label">{t("sub.current")}</div>
              <div className="value">{PLAN_NAMES[data.plan]}</div>
              <div className="sub">{t(`sub.${data.status}` as Key)}</div>
            </div>
            <div className="card kpi">
              <div className="label">{t(data.status === "TRIALING" ? "sub.trialLeft" : "sub.periodLeft")}</div>
              <div className={`value num${left === 0 ? " neg" : ""}`}>{left ?? "—"}</div>
              {end && <div className="sub">{t("sub.until")} {date(end, locale)}</div>}
            </div>
            {LIMITS.slice(0, 2).map(([k, label]) => (
              <div key={k} className="card kpi">
                <div className="label">{t(label)}</div>
                <div className="value num">{data.usage[k]} <span className="muted" style={{ fontSize: 16 }}>/ {limit(data.limits[k])}</span></div>
                {k === "sites" && <div className="sub">{t("sub.products")} : {data.usage.products.toLocaleString(locale)} / {limit(data.limits.products)}</div>}
              </div>
            ))}
          </div>

          <div className="plans">
            {data.plans.map((p) => {
              const mine = p.code === data.plan;
              return (
                <section key={p.code} className={`card plan${mine ? " mine" : ""}`}>
                  <h2>{PLAN_NAMES[p.code]}</h2>
                  <div className="price num">{money(p.monthlyPrice, locale)} <span>{t("sub.perMonth")}</span></div>
                  <div className="muted">{t("sub.perYear").replace("{x}", money(p.annualPrice, locale))}</div>
                  <ul>
                    {LIMITS.map(([k, label]) => <li key={k}><strong className="num">{limit(p.limits[k])}</strong> {t(label).toLowerCase()}</li>)}
                    <li>{t("sub.f.base")}</li>
                    {p.features.includes("reorder") && <li>{t("sub.f.reorder")}</li>}
                    {p.features.includes("advancedAccounting") && <li>{t("sub.f.accounting")}</li>}
                  </ul>
                  {mine
                    ? <button disabled>{t("sub.chosen")}</button>
                    : <button className="primary" disabled={busy} onClick={() => choose(p.code)}>{t("sub.choose")}</button>}
                </section>
              );
            })}
          </div>

          <p className="notice ok">{t("sub.pay")}</p>

          <section className="card">
            <h2>{t("sub.payments")}</h2>
            {data.payments.length === 0 ? <p className="muted">{t("sub.noPayments")}</p> : (
              <table>
                <thead><tr><th>{t("sub.period")}</th><th>{t("sub.current")}</th><th>{t("sub.method")}</th><th className="end">{t("sub.amount")}</th></tr></thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{date(p.periodStart, locale)} → {date(p.periodEnd, locale)} <span className="muted">({p.months} {t("sub.months")})</span></td>
                      <td>{PLAN_NAMES[p.plan]}</td>
                      <td>{p.method.replace("_", " ")}{p.reference ? <span className="muted"> · {p.reference}</span> : null}</td>
                      <td className="end num">{money(p.amount, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
