"use client";

import { useState, type FormEvent } from "react";
import { ExportBar } from "@/components/ExportBar";
import { StockTabs } from "@/components/StockTabs";
import { Toggle } from "@/components/Toggle";
import { api } from "@/lib/api";
import { date, money, qty } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import type { Product } from "../produits/page";

interface Site { id: string; name: string }
interface Level {
  id: string; productId: string; siteId: string; quantity: string; value: number;
  product: { name: string; sku: string; reorderThreshold: string };
  site: { name: string }; lot: { lotNumber: string; expiryDate: string | null } | null;
}

export default function StockPage() {
  const { t, locale } = useI18n();
  const { data: sites } = useApi<Site[]>("/sites");
  const [siteId, setSiteId] = useState("");
  const { data: levels, error, reload } = useApi<Level[]>(`/stock/levels${siteId ? `?siteId=${siteId}` : ""}`);
  const total = levels?.reduce((s, l) => s + Number(l.value), 0) ?? 0;

  return (
    <>
      <div className="head">
        <h1>{t("stock.level")}</h1>
        <StockTabs />
        <ExportBar
          fileName="stock" title={t("stock.level")} rows={levels ?? []}
          columns={[
            { header: t("prod.sku"), value: (l) => l.product.sku, width: 14 },
            { header: t("prod.name"), value: (l) => l.product.name },
            { header: t("common.site"), value: (l) => l.site.name, width: 22 },
            { header: t("stock.lot"), value: (l) => l.lot?.lotNumber, width: 12 },
            { header: t("stock.expiry"), value: (l) => l.lot?.expiryDate?.slice(0, 10), width: 12 },
            { header: t("common.quantity"), value: (l) => Number(l.quantity), numeric: true },
            { header: t("stock.value"), value: (l) => Number(l.value), numeric: true },
          ]}
        />
        <select className="no-print" value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label={t("common.site")}>
          <option value="">{t("common.allSites")}</option>
          {sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <Toggle label={t("stock.movement")}>{(close) => <MovementForm sites={sites ?? []} onDone={() => { close(); reload(); }} onCancel={close} />}</Toggle>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <table>
          <thead>
            <tr><th>{t("prod.name")}</th><th>{t("common.site")}</th><th>{t("stock.lot")}</th><th>{t("stock.expiry")}</th><th className="end">{t("common.quantity")}</th><th className="end">{t("stock.value")}</th></tr>
          </thead>
          <tbody>
            {levels?.map((l) => {
              const low = Number(l.quantity) < Number(l.product.reorderThreshold);
              return (
                <tr key={l.id}>
                  <td><strong>{l.product.name}</strong> <span className="muted num">{l.product.sku}</span></td>
                  <td>{l.site.name}</td>
                  <td className="num">{l.lot?.lotNumber ?? "—"}</td>
                  <td className="num">{l.lot?.expiryDate ? date(l.lot.expiryDate, locale) : "—"}</td>
                  <td className="end num">{low ? <span className="badge warn">{qty(l.quantity, locale)}</span> : qty(l.quantity, locale)}</td>
                  <td className="end num">{money(Number(l.value), locale)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={5}><strong>{t("common.total")}</strong></td><td className="end num"><strong>{money(total, locale)}</strong></td></tr>
          </tfoot>
        </table>
      </section>
    </>
  );
}

function MovementForm({ sites, onDone, onCancel }: { sites: Site[]; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const { data: products } = useApi<Product[]>("/products");
  const [type, setType] = useState("RECEIPT");
  const [productId, setProductId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const product = products?.find((p) => p.id === productId);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const qtyValue = Number(f.get("quantity"));
    try {
      await api("/stock/movements", {
        body: {
          type, siteId: f.get("siteId"), productId,
          quantity: type === "ADJUSTMENT" ? qtyValue : Math.abs(qtyValue),
          unitCost: type === "RECEIPT" ? Number(f.get("unitCost")) : undefined,
          lotNumber: f.get("lotNumber") || undefined,
          expiryDate: f.get("expiryDate") || undefined,
          reason: f.get("reason") || undefined,
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("stock.movement")}</h2>
      <div className="seg" role="group">
        {(["RECEIPT", "LOSS", "ADJUSTMENT"] as const).map((k) => (
          <button type="button" key={k} aria-pressed={type === k} onClick={() => setType(k)}>{t(`stock.type.${k}` as Key)}</button>
        ))}
      </div>
      <div className="row">
        <label>{t("common.site")}
          <select name="siteId" required>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
        <label>{t("prod.name")}
          <select required value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="" disabled>—</option>
            {products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>{t("common.quantity")}<input name="quantity" type="number" step="any" required /></label>
        {type === "RECEIPT" && <label>{t("stock.unitCost")}<input name="unitCost" type="number" min={0} step={1} required defaultValue={product?.purchasePrice ?? ""} /></label>}
      </div>
      {product?.trackLots && (
        <div className="row">
          <label>{t("stock.lot")}<input name="lotNumber" required /></label>
          {type === "RECEIPT" && <label>{t("stock.expiry")}<input name="expiryDate" type="date" required /></label>}
        </div>
      )}
      {type !== "RECEIPT" && <label>{t("stock.reason")}<input name="reason" required minLength={3} /></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}
