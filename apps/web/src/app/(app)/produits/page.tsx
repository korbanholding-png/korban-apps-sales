"use client";

import { useState, type FormEvent } from "react";
import { ExportBar } from "@/components/ExportBar";
import { Toggle } from "@/components/Toggle";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

export interface Product {
  id: string; sku: string; barcode: string | null; name: string; salePrice: number; purchasePrice: number;
  vatRateBp: number; reorderThreshold: number | string; trackLots: boolean; baseUnit: string;
}

export default function ProductsPage() {
  const { t, locale } = useI18n();
  const [q, setQ] = useState("");
  const { data, error, reload } = useApi<Product[]>(`/products${q ? `?q=${encodeURIComponent(q)}` : ""}`);

  return (
    <>
      <div className="head">
        <h1>{t("nav.products")}</h1>
        <ExportBar
          fileName="produits" title={t("nav.products")} rows={data ?? []}
          columns={[
            { header: t("prod.sku"), value: (p) => p.sku, width: 14 },
            { header: t("prod.name"), value: (p) => p.name },
            { header: t("prod.barcode"), value: (p) => p.barcode, width: 18 },
            { header: t("prod.salePrice"), value: (p) => p.salePrice, numeric: true },
            { header: t("prod.purchasePrice"), value: (p) => p.purchasePrice, numeric: true },
            { header: `${t("prod.vat")} %`, value: (p) => p.vatRateBp / 100, numeric: true },
            { header: t("prod.threshold"), value: (p) => Number(p.reorderThreshold), numeric: true },
          ]}
        />
        <input className="no-print" type="search" placeholder={`${t("common.search")} (${t("prod.name")}, ${t("prod.barcode")})`} value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
      </div>
      <Toggle label={t("prod.new")}>{(close) => <ProductForm onDone={() => { close(); reload(); }} onCancel={close} />}</Toggle>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <table>
          <thead>
            <tr><th>{t("prod.sku")}</th><th>{t("prod.name")}</th><th>{t("prod.barcode")}</th><th className="end">{t("prod.salePrice")}</th><th className="end">{t("prod.vat")}</th><th className="end">{t("prod.threshold")}</th></tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <tr key={p.id}>
                <td className="num">{p.sku}</td>
                <td>
                  <strong>{p.name}</strong>
                  {p.trackLots && <> <span className="badge soft">{t("stock.lot")}</span></>}
                </td>
                <td className="num muted">{p.barcode ?? "—"}</td>
                <td className="end num">{money(p.salePrice, locale)}</td>
                <td className="end num">{p.vatRateBp / 100} %</td>
                <td className="end num">{Number(p.reorderThreshold)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <p className="muted">{t("common.empty")}</p>}
      </section>
    </>
  );
}

function ProductForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : undefined);
    try {
      await api("/products", {
        body: {
          sku: f.get("sku"), name: f.get("name"), barcode: f.get("barcode") || undefined,
          salePrice: num("salePrice"), purchasePrice: num("purchasePrice"), vatRateBp: Number(f.get("vat")) * 100,
          reorderThreshold: num("threshold"), trackLots: f.get("trackLots") === "on",
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("prod.new")}</h2>
      <div className="row">
        <label>{t("prod.name")}<input name="name" required minLength={2} /></label>
        <label>{t("prod.sku")}<input name="sku" required /></label>
        <label>{t("prod.barcode")}<input name="barcode" inputMode="numeric" /></label>
      </div>
      <div className="row">
        <label>{t("prod.salePrice")}<input name="salePrice" type="number" min={0} step={1} required /></label>
        <label>{t("prod.purchasePrice")}<input name="purchasePrice" type="number" min={0} step={1} /></label>
        <label>{t("prod.vat")}
          <select name="vat" defaultValue="18"><option value="18">18 %</option><option value="9">9 %</option><option value="0">0 %</option></select>
        </label>
        <label>{t("prod.threshold")}<input name="threshold" type="number" min={0} step="any" /></label>
      </div>
      <label className="check"><input type="checkbox" name="trackLots" style={{ minHeight: 0 }} /> {t("prod.trackLots")}</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}
