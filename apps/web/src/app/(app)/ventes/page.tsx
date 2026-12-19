"use client";

import Link from "next/link";
import { useState } from "react";
import { date, money } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

export interface SaleRow {
  id: string; number: string; docType: "TICKET" | "INVOICE" | "CREDIT_NOTE"; issuedAt: string;
  totalHt: number; totalVat: number; totalTtc: number; fneStatus: string; customer: { name: string } | null;
}

export const DOC_KEY: Record<SaleRow["docType"], Key> = { TICKET: "sale.ticket", INVOICE: "sale.invoice", CREDIT_NOTE: "sale.creditNote" };

export default function SalesPage() {
  const { t, locale } = useI18n();
  const [docType, setDocType] = useState("");
  const { data, error } = useApi<SaleRow[]>(`/sales${docType ? `?docType=${docType}` : ""}`);

  return (
    <>
      <div className="head">
        <h1>{t("nav.sales")}</h1>
        <Link href="/ventes/nouvelle"><button className="accent">+ {t("sale.new")}</button></Link>
      </div>
      <div className="seg" role="group" style={{ alignSelf: "flex-start" }}>
        {(["", "TICKET", "INVOICE", "CREDIT_NOTE"] as const).map((k) => (
          <button key={k} aria-pressed={docType === k} onClick={() => setDocType(k)}>
            {k ? t(DOC_KEY[k]) : t("common.total")}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <table>
          <thead>
            <tr><th>{t("sale.number")}</th><th>{t("common.date")}</th><th>{t("sale.customer")}</th><th className="end">HT</th><th className="end">TTC</th><th>{t("sale.fne")}</th></tr>
          </thead>
          <tbody>
            {data?.map((s) => (
              <tr key={s.id}>
                <td className="num"><Link href={`/ventes/${s.id}`}>{s.number}</Link></td>
                <td className="num">{date(s.issuedAt, locale)}</td>
                <td>{s.customer?.name ?? <span className="muted">{t("sale.noCustomer")}</span>}</td>
                <td className={`end num ${s.docType === "CREDIT_NOTE" ? "neg" : ""}`}>{money(s.totalHt, locale)}</td>
                <td className={`end num ${s.docType === "CREDIT_NOTE" ? "neg" : ""}`}>{money(s.totalTtc, locale)}</td>
                <td>{s.fneStatus === "PENDING" ? <span className="badge warn">{t("sale.fne.PENDING")}</span> : s.fneStatus === "CERTIFIED" ? <span className="badge ok">{t("sale.fne.CERTIFIED")}</span> : <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.length === 0 && <p className="muted">{t("common.empty")}</p>}
      </section>
    </>
  );
}
