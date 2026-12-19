"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { date, money, qty } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { DOC_KEY, type SaleRow } from "../page";

interface Sale extends SaleRow {
  originId: string | null; fneReference: string | null;
  lines: Array<{ id: string; label: string; quantity: string; unitPrice: number; vatRateBp: number; amount: number }>;
  payments: Array<{ id: string; method: string; amount: number }>;
  customer: { name: string; phone: string | null; address: string | null; taxId: string | null } | null;
  site: { name: string };
  company: { name: string; taxId: string | null; address: string | null; phone: string | null };
}

/** Document imprimable : ticket, facture ou avoir. */
export default function SalePage() {
  const { t, locale } = useI18n();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: s, error } = useApi<Sale>(`/sales/${id}`);
  const [reason, setReason] = useState("");
  const [creditError, setCreditError] = useState<string | null>(null);

  if (error) return <p className="error">{error}</p>;
  if (!s) return <p className="muted">{t("common.loading")}</p>;

  async function creditNote() {
    try {
      const av = await api<{ id: string }>(`/sales/${id}/credit-note`, { body: { reason } });
      router.push(`/ventes/${av.id}`);
    } catch (err) {
      setCreditError((err as Error).message);
    }
  }

  const vatByRate = new Map<number, number>();
  for (const l of s.lines) vatByRate.set(l.vatRateBp, (vatByRate.get(l.vatRateBp) ?? 0) + l.amount);

  return (
    <>
      <div className="head no-print">
        <h1>{t(DOC_KEY[s.docType])} {s.number}</h1>
        <button className="primary" onClick={() => window.print()}>{t("sale.print")}</button>
      </div>
      <article className="card" style={{ maxWidth: 820, padding: 32 }}>
        <header className="head" style={{ alignItems: "flex-start", marginBottom: 24 }}>
          <div>
            <h2 style={{ fontSize: 22 }}>{s.company.name}</h2>
            <div className="muted">{s.site.name}</div>
            {s.company.address && <div className="muted">{s.company.address}</div>}
            {s.company.phone && <div className="muted num">{s.company.phone}</div>}
            {s.company.taxId && <div className="muted num">NCC {s.company.taxId}</div>}
          </div>
          <div style={{ textAlign: "end" }}>
            <div style={{ fontFamily: "var(--font-head)", fontWeight: 700, fontSize: 20, color: "var(--indigo)" }}>{t(DOC_KEY[s.docType])}</div>
            <div className="num">{s.number}</div>
            <div className="muted num">{date(s.issuedAt, locale)}</div>
            {s.fneStatus === "PENDING" && <span className="badge warn">{t("sale.fne")} · {t("sale.fne.PENDING")}</span>}
          </div>
        </header>
        <div style={{ marginBottom: 20 }}>
          <div className="muted" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".04em" }}>{t("sale.customer")}</div>
          <strong>{s.customer?.name ?? t("sale.noCustomer")}</strong>
          {s.customer?.taxId && <div className="muted num">NCC {s.customer.taxId}</div>}
        </div>
        <table>
          <thead><tr><th>{t("common.label")}</th><th className="end">{t("common.quantity")}</th><th className="end">{t("common.price")}</th><th className="end">{t("prod.vat")}</th><th className="end">{t("common.amount")}</th></tr></thead>
          <tbody>
            {s.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.label}</td>
                <td className="end num">{qty(l.quantity, locale)}</td>
                <td className="end num">{money(l.unitPrice, locale)}</td>
                <td className="end num">{l.vatRateBp / 100} %</td>
                <td className="end num">{money(l.amount, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ marginInlineStart: "auto", maxWidth: 300, marginTop: 16 }}>
          <table>
            <tbody>
              <tr><td>{t("common.total")} HT</td><td className="end num">{money(s.totalHt, locale)}</td></tr>
              <tr><td>{t("prod.vat")}</td><td className="end num">{money(s.totalVat, locale)}</td></tr>
              <tr><td><strong>{t("common.total")} TTC</strong></td><td className="end num"><strong style={{ fontSize: 18 }}>{money(s.totalTtc, locale)}</strong></td></tr>
              {s.payments.map((p) => (
                <tr key={p.id}><td className="muted">{t("sale.paidWith")} · {p.method === "CASH" ? t("sale.cash") : p.method === "MOBILE_MONEY" ? "Mobile Money" : p.method}</td><td className="end num muted">{money(p.amount, locale)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      {s.docType !== "CREDIT_NOTE" && (
        <section className="card no-print" style={{ maxWidth: 820 }}>
          <h2 style={{ marginBottom: 10 }}>{t("sale.creditNote")}</h2>
          <div className="row">
            <label>{t("stock.reason")}<input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} /></label>
            <button style={{ flex: "none" }} disabled={reason.trim().length < 3} onClick={creditNote}>{t("sale.creditNote")}</button>
          </div>
          {creditError && <p className="error" role="alert">{creditError}</p>}
        </section>
      )}
    </>
  );
}
