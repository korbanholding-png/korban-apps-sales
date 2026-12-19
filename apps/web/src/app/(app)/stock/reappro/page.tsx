"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ExportBar } from "@/components/ExportBar";
import { StockTabs } from "@/components/StockTabs";
import { api } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { unitLabel } from "@/lib/units";
import { useApi } from "@/lib/useApi";

type Status = "STOCKOUT" | "ORDER" | "WATCH" | "OK" | "DORMANT" | "NO_DATA";
interface Row {
  productId: string; sku: string; name: string; baseUnit: string; status: Status;
  onHand: number; onOrder: number; avgDaily: number; daysLeft: number | null; stockoutDate: string | null;
  supplierId: string | null; supplierName: string | null; leadTimeDays: number;
  pack: { unit: string; factor: number; cost: number }; suggestedPacks: number; suggested: number; estimatedCost: number;
}
interface Result { rows: Row[]; totals: { toOrder: number; stockouts: number; estimatedCost: number } }
interface Site { id: string; name: string }

const BADGE: Record<Status, string> = { STOCKOUT: "crit", ORDER: "warn", WATCH: "soft", OK: "ok", DORMANT: "", NO_DATA: "" };

export default function ReorderPage() {
  const { t, locale } = useI18n();
  const { data: sites } = useApi<Site[]>("/sites");
  const [siteId, setSiteId] = useState("");
  const [windowDays, setWindowDays] = useState("60");
  const [cover, setCover] = useState("30");
  const [safety, setSafety] = useState("3");
  const { data, error, reload } = useApi<Result>(siteId ? `/stock/reorder?siteId=${siteId}&window=${windowDays}&cover=${cover}&safety=${safety}` : null);
  // Quantités choisies (en conditionnements), modifiables avant de créer les bons.
  const [packs, setPacks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Array<{ id: string; number: string; supplier: string }>>([]);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => { if (!siteId && sites?.length) setSiteId(sites[0]!.id); }, [sites, siteId]);
  useEffect(() => {
    if (data) setPacks(Object.fromEntries(data.rows.filter((r) => r.suggestedPacks > 0).map((r) => [r.productId, String(r.suggestedPacks)])));
  }, [data]);

  const chosen = useMemo(() => (data?.rows ?? []).filter((r) => Number(packs[r.productId] || 0) > 0), [data, packs]);
  const budget = chosen.reduce((s, r) => s + Number(packs[r.productId]) * r.pack.cost, 0);

  async function createOrders() {
    setBusy(true); setFailure(null);
    const groups = new Map<string, Row[]>();
    for (const r of chosen) groups.set(r.supplierId ?? "", [...(groups.get(r.supplierId ?? "") ?? []), r]);
    const done: typeof created = [];
    try {
      for (const [supplierId, rows] of groups) {
        const po = await api<{ id: string; number: string }>("/purchases", {
          body: {
            siteId, supplierId: supplierId || undefined,
            lines: rows.map((r) => ({ productId: r.productId, unit: r.pack.unit, quantity: Number(packs[r.productId]), unitCost: r.pack.cost })),
          },
        });
        done.push({ id: po.id, number: po.number, supplier: rows[0]!.supplierName ?? t("ro.noSupplier") });
      }
      setCreated(done);
      reload();
    } catch (e) {
      setFailure((e as Error).message);
      setCreated(done);
    } finally {
      setBusy(false);
    }
  }

  const days = (r: Row) => (r.daysLeft === null ? "—" : `${r.daysLeft.toLocaleString(locale)} ${t("ro.days")}`);

  return (
    <>
      <div className="head">
        <h1>{t("ro.title")}</h1>
        <StockTabs />
      </div>
      <div className="row no-print" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "0 1 220px" }}>{t("common.site")}
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>{sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
        <label style={{ flex: "0 1 170px" }}>{t("ro.window")}<input type="number" min={7} max={365} value={windowDays} onChange={(e) => setWindowDays(e.target.value)} /></label>
        <label style={{ flex: "0 1 190px" }}>{t("ro.cover")}<input type="number" min={1} max={180} value={cover} onChange={(e) => setCover(e.target.value)} /></label>
        <label style={{ flex: "0 1 130px" }}>{t("ro.safety")}<input type="number" min={0} max={60} value={safety} onChange={(e) => setSafety(e.target.value)} /></label>
        <span style={{ flex: 1 }} />
        {data && (
          <ExportBar
            fileName="reapprovisionnement" title={t("ro.title")} rows={data.rows}
            columns={[
              { header: t("prod.sku"), value: (r) => r.sku, width: 12 },
              { header: t("prod.name"), value: (r) => r.name, width: 28 },
              { header: "Statut", value: (r) => t(`ro.status.${r.status}` as Key), width: 14 },
              { header: t("ro.onHand"), value: (r) => r.onHand, numeric: true },
              { header: t("ro.onOrder"), value: (r) => r.onOrder, numeric: true },
              { header: t("ro.perDay"), value: (r) => r.avgDaily, numeric: true },
              { header: t("ro.daysLeft"), value: (r) => r.daysLeft, numeric: true },
              { header: t("ro.supplier"), value: (r) => r.supplierName, width: 24 },
              { header: t("ro.suggested"), value: (r) => Number(packs[r.productId] || 0), numeric: true },
              { header: t("prod.packUnit"), value: (r) => r.pack.unit, width: 12 },
              { header: t("ro.cost"), value: (r) => Number(packs[r.productId] || 0) * r.pack.cost, numeric: true },
            ]}
          />
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {created.length > 0 && (
        <p className="notice ok" role="status">
          {t("ro.created")} : {created.map((c, i) => <span key={c.id}>{i > 0 && " · "}<Link href={`/achats/${c.id}`}>{c.number}</Link> ({c.supplier})</span>)}
        </p>
      )}
      {data && (
        <>
          <div className="grid kpis">
            <div className="card kpi"><div className="label">{t("ro.stockouts")}</div><div className={`value num${data.totals.stockouts ? " neg" : ""}`}>{data.totals.stockouts}</div></div>
            <div className="card kpi"><div className="label">{t("ro.toOrder")}</div><div className="value num">{chosen.length}</div></div>
            <div className="card kpi accent"><div className="label">{t("ro.budget")}</div><div className="value num">{money(budget, locale)}</div></div>
            <div className="card kpi no-print" style={{ display: "flex", alignItems: "center" }}>
              <button className="primary" disabled={busy || chosen.length === 0 || !siteId} onClick={createOrders} style={{ width: "100%" }}>{t("ro.create")}</button>
            </div>
          </div>
          <section className="card">
            <table>
              <thead>
                <tr>
                  <th>{t("prod.name")}</th><th /><th className="end">{t("ro.onHand")}</th><th className="end">{t("ro.onOrder")}</th>
                  <th className="end">{t("ro.perDay")}</th><th className="end">{t("ro.daysLeft")}</th><th>{t("ro.supplier")}</th>
                  <th className="end">{t("ro.suggested")}</th><th className="end">{t("ro.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const n = Number(packs[r.productId] || 0);
                  return (
                    <tr key={r.productId}>
                      <td><strong>{r.name}</strong> <span className="muted num">{r.sku}</span></td>
                      <td><span className={`badge ${BADGE[r.status]}`}>{t(`ro.status.${r.status}` as Key)}</span></td>
                      <td className={`end num${r.onHand <= 0 ? " neg" : ""}`}>{r.onHand.toLocaleString(locale)} <span className="muted">{unitLabel(r.baseUnit, locale)}</span></td>
                      <td className="end num">{r.onOrder ? r.onOrder.toLocaleString(locale) : <span className="muted">—</span>}</td>
                      <td className="end num">{r.avgDaily ? r.avgDaily.toLocaleString(locale, { maximumFractionDigits: 1 }) : <span className="muted">—</span>}</td>
                      <td className="end num" title={r.stockoutDate ? date(r.stockoutDate, locale) : undefined}>{days(r)}</td>
                      <td>{r.supplierName ?? <span className="muted">{t("ro.noSupplier")}</span>}<div className="muted" style={{ fontSize: 12 }}>{t("ro.leadTime")} {r.leadTimeDays} {t("ro.days")}</div></td>
                      <td className="end">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <input type="number" min={0} step={1} value={packs[r.productId] ?? ""} placeholder="0" className="no-print"
                            onChange={(e) => setPacks((p) => ({ ...p, [r.productId]: e.target.value }))} style={{ width: 70, textAlign: "end" }} />
                          <span className="muted">{unitLabel(r.pack.unit, locale)}{r.pack.factor !== 1 ? ` ×${r.pack.factor}` : ""}</span>
                        </span>
                      </td>
                      <td className="end num">{n ? money(n * r.pack.cost, locale) : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted" style={{ fontSize: 13 }}>{t("ro.how")}</p>
          </section>
        </>
      )}
    </>
  );
}
