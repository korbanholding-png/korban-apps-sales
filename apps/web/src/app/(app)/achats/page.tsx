"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ExportBar } from "@/components/ExportBar";
import { Toggle } from "@/components/Toggle";
import { api } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import type { Product } from "../produits/page";
import { packsOf, unitLabel } from "@/lib/units";

export interface PurchaseRow {
  id: string; number: string; status: string; orderedAt: string; supplierRef: string | null;
  totalHt: number; totalTtc: number; payable: number; paidAmount: number;
  supplier: { name: string } | null; site: { name: string };
}
interface Site { id: string; name: string }
interface Supplier { id: string; name: string }

export const STATUS_BADGE: Record<string, string> = { ORDERED: "soft", PARTIALLY_RECEIVED: "warn", RECEIVED: "ok", CANCELLED: "", DRAFT: "" };

export default function PurchasesPage() {
  const { t, locale } = useI18n();
  const { data, error, reload } = useApi<PurchaseRow[]>("/purchases");
  const rows = data ?? [];
  return (
    <>
      <div className="head">
        <h1>{t("nav.purchases")}</h1>
        <ExportBar
          fileName="achats" title={t("nav.purchases")} rows={rows}
          columns={[
            { header: t("pur.number"), value: (r) => r.number },
            { header: t("common.date"), value: (r) => r.orderedAt.slice(0, 10), width: 12 },
            { header: t("exp.supplier"), value: (r) => r.supplier?.name },
            { header: t("pur.supplierRef"), value: (r) => r.supplierRef },
            { header: t("common.status"), value: (r) => t(`pur.status.${r.status}` as Key), width: 16 },
            { header: "TTC", value: (r) => r.totalTtc, numeric: true },
            { header: t("pur.payable"), value: (r) => r.payable, numeric: true },
            { header: t("pur.paid"), value: (r) => r.paidAmount, numeric: true },
          ]}
        />
      </div>
      <Toggle label={t("pur.new")}>{(close) => <PurchaseForm onDone={() => { close(); reload(); }} onCancel={close} />}</Toggle>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <table>
          <thead>
            <tr><th>{t("pur.number")}</th><th>{t("common.date")}</th><th>{t("exp.supplier")}</th><th>{t("common.site")}</th><th /><th className="end">TTC</th><th className="end">{t("pur.remaining")}</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="num"><Link href={`/achats/${p.id}`}>{p.number}</Link></td>
                <td className="num">{date(p.orderedAt, locale)}</td>
                <td>{p.supplier?.name ?? "—"}</td>
                <td>{p.site.name}</td>
                <td><span className={`badge ${STATUS_BADGE[p.status]}`}>{t(`pur.status.${p.status}` as Key)}</span></td>
                <td className="end num">{money(p.totalTtc, locale)}</td>
                <td className="end num">{p.payable - p.paidAmount > 0 ? money(p.payable - p.paidAmount, locale) : <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <p className="muted">{t("common.empty")}</p>}
      </section>
    </>
  );
}

interface DraftLine { productId: string; unit: string; quantity: string; unitCost: string }

function PurchaseForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t, locale } = useI18n();
  const { data: sites } = useApi<Site[]>("/sites");
  const { data: suppliers, reload: reloadSuppliers } = useApi<Supplier[]>("/suppliers");
  const { data: products } = useApi<Product[]>("/products");
  const [lines, setLines] = useState<DraftLine[]>([{ productId: "", unit: "", quantity: "", unitCost: "" }]);
  const [supplierId, setSupplierId] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [error, setError] = useState<string | null>(null);

  const setLine = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function addSupplier() {
    const s = await api<Supplier>("/suppliers", { body: { name: newSupplier } });
    setNewSupplier("");
    reloadSuppliers();
    setSupplierId(s.id);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api("/purchases", {
        body: {
          siteId: f.get("siteId"), supplierId: supplierId || undefined, supplierRef: f.get("supplierRef") || undefined,
          freightHt: Number(f.get("freightHt") || 0), customsDuties: Number(f.get("customsDuties") || 0),
          lines: lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, unit: l.unit || undefined, quantity: Number(l.quantity), unitCost: Number(l.unitCost) })),
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("pur.new")}</h2>
      <div className="row">
        <label>{t("common.site")}<select name="siteId" required>{sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>{t("exp.supplier")}
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">—</option>
            {suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>{t("pur.newSupplier")}
          <span style={{ display: "flex", gap: 6 }}>
            <input value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} style={{ flex: 1 }} />
            <button type="button" disabled={newSupplier.trim().length < 2} onClick={addSupplier}>{t("common.add")}</button>
          </span>
        </label>
        <label>{t("pur.supplierRef")}<input name="supplierRef" /></label>
      </div>
      <table>
        <thead><tr><th>{t("prod.name")}</th><th>{t("prod.packUnit")}</th><th className="end">{t("common.quantity")}</th><th className="end">{t("pur.unitCost")}</th><th className="end">{t("prod.baseUnit")}</th><th /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                <select value={l.productId} required={i === 0} style={{ width: "100%" }}
                  onChange={(e) => {
                    const p = products?.find((x) => x.id === e.target.value);
                    // Par défaut le plus grand conditionnement (on achète au carton), avec son prix.
                    const pk = p ? packsOf(p).at(-1)! : null;
                    setLine(i, { productId: e.target.value, unit: pk?.unit ?? "", unitCost: pk ? String(pk.purchasePrice) : "" });
                  }}>
                  <option value="">—</option>
                  {products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </td>
              <td>
                <select value={l.unit} disabled={!l.productId} onChange={(e) => {
                  const pk = packsOf(products!.find((x) => x.id === l.productId)!).find((x) => x.unit === e.target.value);
                  setLine(i, { unit: e.target.value, unitCost: pk ? String(pk.purchasePrice) : l.unitCost });
                }}>
                  {(() => { const p = products?.find((x) => x.id === l.productId); return p ? packsOf(p).map((pk) => (
                    <option key={pk.unit} value={pk.unit}>{unitLabel(pk.unit, locale)}{pk.factor !== 1 ? ` (${pk.factor} ${unitLabel(p.baseUnit, locale)})` : ""}</option>
                  )) : <option value="">—</option>; })()}
                </select>
              </td>
              <td className="end"><input type="number" min={0.001} step="any" required={!!l.productId} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} style={{ width: 110, textAlign: "end" }} /></td>
              <td className="end"><input type="number" min={0} step={1} required={!!l.productId} value={l.unitCost} onChange={(e) => setLine(i, { unitCost: e.target.value })} style={{ width: 130, textAlign: "end" }} /></td>
              <td className="end num muted">{(() => {
                const p = products?.find((x) => x.id === l.productId);
                const pk = p && packsOf(p).find((x) => x.unit === l.unit);
                if (!p || !pk || !l.quantity) return "—";
                const q = Number(l.quantity) * pk.factor;
                return `${q.toLocaleString(locale)} ${unitLabel(p.baseUnit, locale)}${l.unitCost && pk.factor !== 1 ? ` · ${money(Math.round(Number(l.unitCost) / pk.factor), locale)}/${unitLabel(p.baseUnit, locale)}` : ""}`;
              })()}</td>
              <td className="end"><button type="button" aria-label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length === 1} style={{ minHeight: 34, padding: "4px 10px" }}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div><button type="button" onClick={() => setLines((ls) => [...ls, { productId: "", unit: "", quantity: "", unitCost: "" }])}>+ {t("sale.addLine")}</button></div>
      <div className="row">
        <label>{t("pur.freight")}<input name="freightHt" type="number" min={0} step={1} /></label>
        <label>{t("pur.duties")}<input name="customsDuties" type="number" min={0} step={1} /></label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}
