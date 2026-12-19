"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import type { Product } from "../../produits/page";
import { packsOf, unitLabel } from "@/lib/units";

interface Site { id: string; name: string }
interface Customer { id: string; name: string }
interface Treasury { id: string; name: string; kind: "CASH" | "BANK" | "MOBILE_MONEY" }
interface Line { product: Product; unit: string; quantity: number }

/** Prix du conditionnement choisi (pièce, carton, kg…). */
const priceOf = (l: Line) => packsOf(l.product).find((p) => p.unit === l.unit)?.salePrice ?? l.product.salePrice;

const METHOD = { CASH: "CASH", BANK: "BANK_TRANSFER", MOBILE_MONEY: "MOBILE_MONEY" } as const;

/** Caisse : scan ou recherche, panier, client, paiement en espèces ou Mobile Money. */
export default function NewSalePage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { data: sites } = useApi<Site[]>("/sites");
  const { data: products } = useApi<Product[]>("/products");
  const { data: customers } = useApi<Customer[]>("/customers");
  const { data: treasury } = useApi<Treasury[]>("/treasury-accounts");
  const [siteId, setSiteId] = useState("");
  const [docType, setDocType] = useState<"TICKET" | "INVOICE">("TICKET");
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [payWith, setPayWith] = useState("");
  const [paid, setPaid] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (sites?.length && !siteId) setSiteId(sites[0].id); }, [sites, siteId]);
  useEffect(() => {
    if (treasury?.length && !payWith) setPayWith((treasury.find((a) => a.kind === "CASH") ?? treasury[0]).id);
  }, [treasury, payWith]);

  const total = useMemo(() => lines.reduce((s, l) => s + Math.round(l.quantity * priceOf(l)), 0), [lines]);
  const matches = search.length > 1
    ? products?.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()) || p.sku.toLowerCase().includes(search.toLowerCase())).slice(0, 6) ?? []
    : [];

  function add(p: Product) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product.id === p.id && l.unit === p.baseUnit);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { product: p, unit: p.baseUnit, quantity: 1 }];
    });
    setSearch("");
  }

  /** Un lecteur de code-barres tape le code puis « Entrée ». */
  async function onScan(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || !search.trim()) return;
    e.preventDefault();
    try {
      // Code-barres d'un carton : une ligne « 1 carton » au prix du carton.
      const r = await api<{ product: Product; unit: string; factor: number }>(`/products/barcode/${encodeURIComponent(search.trim())}`);
      setLines((ls) => {
        const i = ls.findIndex((l) => l.product.id === r.product.id && l.unit === r.unit);
        if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
        return [...ls, { product: r.product, unit: r.unit, quantity: 1 }];
      });
      setSearch("");
      setError(null);
    } catch {
      if (matches[0]) add(matches[0]);
      else setError(`${search} : ${t("common.notFound")}`);
    }
  }

  async function validate() {
    setBusy(true);
    setError(null);
    const amount = paid === "" ? total : Math.min(Number(paid), total);
    const account = treasury?.find((a) => a.id === payWith);
    try {
      const sale = await api<{ id: string }>("/sales", {
        body: {
          siteId, docType, customerId: customerId || undefined,
          lines: lines.map((l) => ({ productId: l.product.id, unit: l.unit, quantity: l.quantity })),
          payments: amount > 0 && account ? [{ treasuryAccountId: account.id, method: METHOD[account.kind], amount }] : [],
        },
      });
      router.push(`/ventes/${sale.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="head">
        <h1>{t("sale.new")}</h1>
        <div className="seg" role="group">
          <button aria-pressed={docType === "TICKET"} onClick={() => setDocType("TICKET")}>{t("sale.ticket")}</button>
          <button aria-pressed={docType === "INVOICE"} onClick={() => setDocType("INVOICE")}>{t("sale.invoice")}</button>
        </div>
      </div>
      <div className="grid two">
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ position: "relative" }}>
            <input
              autoFocus
              style={{ width: "100%", fontSize: 17 }}
              placeholder={`${t("sale.addLine")} : ${t("prod.barcode")} / ${t("prod.name")}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={onScan}
            />
            {matches.length > 0 && (
              <div className="card" style={{ position: "absolute", insetInline: 0, top: 50, zIndex: 5, padding: 6 }}>
                {matches.map((p) => (
                  <button key={p.id} onClick={() => add(p)} style={{ display: "flex", width: "100%", justifyContent: "space-between", border: 0 }}>
                    <span>{p.name}</span><span className="num muted">{money(p.salePrice, locale)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <table>
            <thead><tr><th>{t("prod.name")}</th><th>{t("common.unit")}</th><th className="end">{t("common.quantity")}</th><th className="end">{t("common.price")}</th><th className="end">{t("common.amount")}</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.product.name}</td>
                  <td>
                    {(l.product.units?.length ?? 0) > 0 ? (
                      <select value={l.unit} aria-label={t("common.unit")}
                        onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))}>
                        {packsOf(l.product).map((pk) => (
                          <option key={pk.unit} value={pk.unit}>{unitLabel(pk.unit, locale)}{pk.factor !== 1 ? ` ×${pk.factor}` : ""}</option>
                        ))}
                      </select>
                    ) : <span className="muted">{unitLabel(l.unit, locale)}</span>}
                  </td>
                  <td className="end">
                    <input type="number" min={0.001} step="any" value={l.quantity} style={{ width: 90, textAlign: "end" }}
                      onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)))} />
                  </td>
                  <td className="end num">{money(priceOf(l), locale)}</td>
                  <td className="end num">{money(Math.round(l.quantity * priceOf(l)), locale)}</td>
                  <td className="end"><button aria-label={t("common.remove")} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} style={{ minHeight: 34, padding: "4px 10px" }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {lines.length === 0 && <p className="muted">{t("common.empty")}</p>}
        </section>
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label>{t("common.site")}
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>{sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>{t("sale.customer")}
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">{t("sale.noCustomer")}</option>
              {customers?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div className="kpi" style={{ padding: "10px 0" }}>
            <div className="label">{t("common.total")} TTC</div>
            <div className="value num" style={{ fontSize: 34 }}>{money(total, locale)}</div>
          </div>
          <label>{t("sale.paidWith")}
            <select value={payWith} onChange={(e) => setPayWith(e.target.value)}>{treasury?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </label>
          <label>{t("sale.payment")}
            <input type="number" min={0} step={1} placeholder={String(total)} value={paid} onChange={(e) => setPaid(e.target.value)} />
          </label>
          {paid !== "" && Number(paid) > total && <p className="success">{t("sale.change")} : {money(Number(paid) - total, locale)}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="accent" style={{ minHeight: 54, fontSize: 17 }} disabled={busy || lines.length === 0 || !siteId} onClick={validate}>
            {t("sale.validate")}
          </button>
        </section>
      </div>
    </>
  );
}
