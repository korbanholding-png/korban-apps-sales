"use client";

import { useState } from "react";
import { AccountingTabs } from "@/components/AccountingTabs";
import { api } from "@/lib/api";
import { date, isoDay, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Period {
  id: string; startsOn: string; endsOn: string; status: "OPEN" | "LOCKED";
  months: Array<{ month: string; locked: boolean }>;
}

const monthName = (m: string, locale: string) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString(locale === "ar" ? "ar" : locale, { month: "long", year: "numeric" });

export default function ClosingsPage() {
  const { t, locale } = useI18n();
  const { data, error, reload } = useApi<Period[]>("/accounting/periods");
  // Une clôture est définitive : un premier clic montre l'avertissement, le second confirme.
  const [pending, setPending] = useState<string | null>(null);
  const [stockValue, setStockValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const today = isoDay();

  async function run(key: string, path: string, body?: unknown) {
    setBusy(true); setFailure(null); setMessage(null);
    try {
      const r = await api<{ result?: number }>(path, { method: "POST", body: body ?? {} });
      setMessage(r.result !== undefined ? `${t("acc.closeDone")} · ${t("acc.result")} : ${money(r.result, locale)}` : `${t("acc.closeDone")} · ${key}`);
      setPending(null); setStockValue("");
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="head"><h1>{t("acc.tabClosings")}</h1></div>
      <AccountingTabs />
      {error && <p className="error">{error}</p>}
      {message && <p className="notice ok" role="status">{message}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {data?.slice().reverse().map((fy) => {
        const firstOpen = fy.months.find((m) => !m.locked)?.month;
        const last = fy.months.at(-1)!.month;
        const yearOver = fy.endsOn < today;
        return (
          <section key={fy.id} className="card stack" style={{ marginBottom: 16 }}>
            <div className="head" style={{ marginBottom: 0 }}>
              <h2>{t("acc.fiscalYear")} {fy.startsOn.slice(0, 4)} <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>{date(fy.startsOn, locale)} – {date(fy.endsOn, locale)}</span></h2>
              <span className={`badge ${fy.status === "LOCKED" ? "soft" : "ok"}`}>{fy.status === "LOCKED" ? t("acc.closed") : t("acc.open")}</span>
            </div>
            <div className="months">
              {fy.months.map((m) => {
                const over = new Date(Date.UTC(+m.month.slice(0, 4), +m.month.slice(5, 7), 0)).toISOString().slice(0, 10) < today;
                const canClose = fy.status === "OPEN" && !m.locked && m.month === firstOpen && m.month !== last && over;
                return (
                  <div key={m.month} className={`month${m.locked ? " locked" : ""}`}>
                    <div className="month-name">{monthName(m.month, locale)}</div>
                    <div className="muted" style={{ fontSize: 13 }}>{m.locked ? `🔒 ${t("acc.closed")}` : t("acc.open")}</div>
                    {canClose && pending !== m.month && (
                      <button type="button" onClick={() => setPending(m.month)} style={{ minHeight: 34, padding: "4px 10px", marginTop: 6 }}>{t("acc.closeMonth")}</button>
                    )}
                    {canClose && pending === m.month && (
                      <div className="stack" style={{ gap: 6, marginTop: 6 }}>
                        <span style={{ fontSize: 12 }}>{t("acc.closeMonthWarn")}</span>
                        <button type="button" className="primary" disabled={busy} onClick={() => run(m.month, `/accounting/months/${m.month}/close`)} style={{ minHeight: 34, padding: "4px 10px" }}>{t("acc.confirmClose")}</button>
                        <button type="button" onClick={() => setPending(null)} style={{ minHeight: 34, padding: "4px 10px" }}>{t("common.cancel")}</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {fy.status === "OPEN" && (
              <div className="stack" style={{ gap: 8 }}>
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>{t("acc.lastMonthNote")}</p>
                {yearOver && pending !== fy.id && (
                  <div><button type="button" className="primary" onClick={() => setPending(fy.id)}>{t("acc.closeYear")} {fy.startsOn.slice(0, 4)}</button></div>
                )}
                {yearOver && pending === fy.id && (
                  <div className="card stack" style={{ background: "var(--bg)" }}>
                    <p style={{ margin: 0 }}>{t("acc.closeYearWarn")}</p>
                    <label>{t("acc.stockValue")}
                      <input type="number" min={0} step={1} value={stockValue} onChange={(e) => setStockValue(e.target.value)} style={{ maxWidth: 240 }} />
                      <span className="muted" style={{ fontSize: 12 }}>{t("acc.stockValueHint")}</span>
                    </label>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      <button type="button" onClick={() => setPending(null)} style={{ flex: "none" }}>{t("common.cancel")}</button>
                      <button type="button" className="primary" disabled={busy} style={{ flex: "none" }}
                        onClick={() => run(fy.id, `/accounting/fiscal-years/${fy.id}/close`, stockValue === "" ? {} : { closingStockValue: Number(stockValue) })}>
                        {t("acc.confirmClose")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
