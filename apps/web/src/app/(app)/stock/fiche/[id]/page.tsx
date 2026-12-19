"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ExportBar } from "@/components/ExportBar";
import { date, isoDay, money, qty } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Line {
  date: string; type: string; label: string; site: string; lot: string | null; reason: string | null;
  entryQty: number; exitQty: number; unitCost: number; value: number; balanceQty: number; balanceValue: number;
}
interface Card {
  product: { sku: string; name: string; unit: string; salePrice: number };
  opening: { quantity: number; value: number };
  closing: { quantity: number; value: number };
  lines: Line[];
}

/** Fiche de stock : chaque entrée et sortie, avec le solde en quantité et en valeur après chaque mouvement. */
export default function StockCardPage() {
  const { t, locale } = useI18n();
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const [from, setFrom] = useState(sp.get("from") ?? `${isoDay().slice(0, 7)}-01`);
  const [to, setTo] = useState(sp.get("to") ?? isoDay());
  const siteId = sp.get("siteId");
  const { data: c, error } = useApi<Card>(`/stock/card/${id}?from=${from}&to=${to}${siteId ? `&siteId=${siteId}` : ""}`);
  const q = (n: number) => (n ? qty(n, locale) : "");

  return (
    <>
      <div className="head">
        <div>
          <Link href="/stock/etat" className="no-print">← {t("rep.title")}</Link>
          <h1>{t("rep.card")} · {c?.product.name ?? "…"}</h1>
          {c && <div className="muted num">{c.product.sku} · {c.product.unit}</div>}
        </div>
        {c && (
          <ExportBar
            fileName={`fiche-stock-${c.product.sku}-${from}-${to}`} title={`${t("rep.card")} ${c.product.sku}`} rows={c.lines}
            columns={[
              { header: t("common.date"), value: (l) => l.date.slice(0, 10), width: 12 },
              { header: t("rep.movement"), value: (l) => l.label, width: 18 },
              { header: t("common.site"), value: (l) => l.site, width: 20 },
              { header: t("stock.lot"), value: (l) => l.lot, width: 10 },
              { header: t("rep.entries"), value: (l) => l.entryQty || null, numeric: true },
              { header: t("rep.exits"), value: (l) => l.exitQty || null, numeric: true },
              { header: t("stock.unitCost"), value: (l) => l.unitCost, numeric: true },
              { header: t("rep.value"), value: (l) => l.value, numeric: true },
              { header: `${t("rep.balance")} ${t("rep.qty")}`, value: (l) => l.balanceQty, numeric: true },
              { header: `${t("rep.balance")} ${t("rep.value")}`, value: (l) => l.balanceValue, numeric: true },
            ]}
          />
        )}
      </div>
      <div className="row no-print">
        <label style={{ flex: "0 1 170px" }}>{t("acc.from")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ flex: "0 1 170px" }}>{t("acc.to")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {error && <p className="error">{error}</p>}
      {c && (
        <section className="card">
          <table style={{ fontSize: 14 }}>
            <thead>
              <tr>
                <th>{t("common.date")}</th><th>{t("rep.movement")}</th><th>{t("common.site")}</th><th>{t("stock.lot")}</th>
                <th className="end">{t("rep.entries")}</th><th className="end">{t("rep.exits")}</th><th className="end">{t("stock.unitCost")}</th>
                <th className="end">{t("rep.balance")} {t("rep.qty")}</th><th className="end">{t("rep.balance")} {t("rep.value")}</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ background: "var(--indigo-soft)" }}>
                <td className="num">{date(from, locale)}</td><td colSpan={6}><strong>{t("rep.initial")}</strong></td>
                <td className="end num"><strong>{qty(c.opening.quantity, locale)}</strong></td>
                <td className="end num"><strong>{money(c.opening.value, locale)}</strong></td>
              </tr>
              {c.lines.map((l, i) => (
                <tr key={i}>
                  <td className="num">{date(l.date, locale)}</td>
                  <td>{l.label}{l.reason ? <span className="muted"> · {l.reason}</span> : null}</td>
                  <td>{l.site}</td>
                  <td className="num">{l.lot ?? ""}</td>
                  <td className="end num" style={{ color: "var(--ok)" }}>{q(l.entryQty)}</td>
                  <td className="end num" style={{ color: "var(--crit)" }}>{q(l.exitQty)}</td>
                  <td className="end num">{money(l.unitCost, locale)}</td>
                  <td className="end num">{qty(l.balanceQty, locale)}</td>
                  <td className="end num">{money(l.balanceValue, locale)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: "var(--indigo-soft)" }}>
                <td className="num">{date(to, locale)}</td><td colSpan={6}><strong>{t("rep.final")}</strong></td>
                <td className="end num"><strong>{qty(c.closing.quantity, locale)}</strong></td>
                <td className="end num"><strong>{money(c.closing.value, locale)}</strong></td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}
    </>
  );
}
