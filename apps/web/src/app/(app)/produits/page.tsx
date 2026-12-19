"use client";

import { Fragment, useState, type FormEvent } from "react";
import { ExportBar } from "@/components/ExportBar";
import { Toggle } from "@/components/Toggle";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { PackEditor, toPayload, type DraftPack } from "@/components/PackEditor";
import { unitLabel, type Pack } from "@/lib/units";

export interface Product {
  id: string; sku: string; barcode: string | null; name: string; salePrice: number; purchasePrice: number;
  vatRateBp: number; reorderThreshold: number | string; trackLots: boolean; baseUnit: string; units?: Pack[];
}

export default function ProductsPage() {
  const { t, locale } = useI18n();
  const [q, setQ] = useState("");
  const { data, error, reload } = useApi<Product[]>(`/products${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const [editing, setEditing] = useState<string | null>(null);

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
            { header: t("prod.baseUnit"), value: (p) => p.baseUnit, width: 12 },
            { header: t("prod.packs"), value: (p) => (p.units ?? []).map((u) => `${u.unit} = ${Number(u.factor)} ${p.baseUnit}`).join(" ; "), width: 28 },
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
            <tr><th>{t("prod.sku")}</th><th>{t("prod.name")}</th><th>{t("prod.barcode")}</th><th>{t("common.unit")} · {t("prod.packs")}</th><th className="end">{t("prod.salePrice")}</th><th className="end">{t("prod.vat")}</th><th className="end">{t("prod.threshold")}</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <Fragment key={p.id}>
              <tr>
                <td className="num">{p.sku}</td>
                <td>
                  <strong>{p.name}</strong>
                  {p.trackLots && <> <span className="badge soft">{t("stock.lot")}</span></>}
                </td>
                <td className="num muted">{p.barcode ?? "—"}</td>
                <td>
                  <span className="badge soft">{unitLabel(p.baseUnit, locale)}</span>
                  {(p.units ?? []).map((u) => (
                    <span key={u.unit} className="muted" style={{ fontSize: 13 }}> · {unitLabel(u.unit, locale)} ×{Number(u.factor)}</span>
                  ))}
                </td>
                <td className="end num">{money(p.salePrice, locale)}</td>
                <td className="end num">{p.vatRateBp / 100} %</td>
                <td className="end num">{Number(p.reorderThreshold)}</td>
                <td className="end no-print">
                  <button type="button" onClick={() => setEditing(editing === p.id ? null : p.id)} style={{ minHeight: 34, padding: "4px 12px" }}>{t("prod.editPacks")}</button>
                </td>
              </tr>
              {editing === p.id && (
                <tr><td colSpan={8} style={{ background: "var(--bg)" }}>
                  <PacksForm product={p} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
                </td></tr>
              )}
              </Fragment>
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
  const [baseUnit, setBaseUnit] = useState("pièce");
  const [packs, setPacks] = useState<DraftPack[]>([]);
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
          baseUnit: baseUnit.trim() || "pièce", units: toPayload(packs),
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
      <PackEditor baseUnit={baseUnit} onBaseUnit={setBaseUnit} packs={packs} onPacks={setPacks} />
      <label className="check"><input type="checkbox" name="trackLots" style={{ minHeight: 0 }} /> {t("prod.trackLots")}</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}

function PacksForm({ product, onDone, onCancel }: { product: Product; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [baseUnit, setBaseUnit] = useState(product.baseUnit);
  const [packs, setPacks] = useState<DraftPack[]>(
    (product.units ?? []).map((u) => ({
      unit: u.unit, factor: String(Number(u.factor)), barcode: u.barcode ?? "",
      purchasePrice: u.purchasePrice == null ? "" : String(u.purchasePrice), salePrice: u.salePrice == null ? "" : String(u.salePrice),
    })),
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await api(`/products/${product.id}/units`, {
        method: "PUT",
        body: { baseUnit: baseUnit.trim() !== product.baseUnit ? baseUnit.trim() : undefined, units: toPayload(packs) },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form className="stack" onSubmit={submit} style={{ padding: "8px 4px" }}>
      <h3>{t("prod.editPacks")} · {product.name}</h3>
      <PackEditor baseUnit={baseUnit} onBaseUnit={setBaseUnit} packs={packs} onPacks={setPacks} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}

