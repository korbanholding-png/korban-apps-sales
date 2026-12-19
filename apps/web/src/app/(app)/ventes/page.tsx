"use client";

import Link from "next/link";
import { ExportBar } from "@/components/ExportBar";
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
        <div className="row" style={{ flex: "none" }}>
          <ExportBar
            fileName="ventes" title={t("nav.sales")} rows={data ?? []}
            columns={[
              { header: t("sale.number"), value: (s) => s.number, width: 18 },
              { header: t("common.date"), value: (s) => s.issuedAt.slice(0, 10), width: 12 },
              { header: "Type", value: (s) => t(DOC_KEY[s.docType]), width: 16 },
              { header: t("sale.customer"), value: (s) => s.customer?.name ?? t("sale.noCustomer") },
              { header: "HT", value: (s) => (s.docType === "CREDIT_NOTE" ? -s.totalHt : s.totalHt), numeric: true },
              { header: t("prod.vat"), value: (s) => (s.docType === "CREDIT_NOTE" ? -s.totalVat : s.totalVat), numeric: true },
              { header: "TTC", value: (s) => (s.docType === "CREDIT_NOTE" ? -s.totalTtc : s.totalTtc), numeric: true },
              { header: t("sale.fne"), value: (s) => (s.fneStatus === "NOT_REQUIRED" ? "" : t(`sale.fne.${s.fneStatus}` as Key)), width: 16 },
            ]}
          />
          <Link href="/ventes/nouvelle" className="no-print"><button className="accent">+ {t("sale.new")}</button></Link>
        </div>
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
