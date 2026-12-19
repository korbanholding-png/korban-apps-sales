"use client";

import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { date, money, qty } from "@/lib/format";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { unitLabel } from "@/lib/units";
import { STATUS_BADGE, type PurchaseRow } from "../page";

interface Purchase extends PurchaseRow {
  freightHt: number; customsDuties: number; totalVat: number;
  lines: Array<{ id: string; quantityOrdered: string; quantityReceived: string; unit: string; factor: string; unitCost: number; vatRateBp: number; product: { name: string; sku: string; trackLots: boolean; baseUnit: string } }>;
}
interface Treasury { id: string; name: string; kind: string }

export default function PurchasePage() {
  const { t, locale } = useI18n();
  const { id } = useParams<{ id: string }>();
  const { data: p, error, reload } = useApi<Purchase>(`/purchases/${id}`);
  const { data: treasury } = useApi<Treasury[]>("/treasury-accounts");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (error) return <p className="error">{error}</p>;
  if (!p) return <p className="muted">{t("common.loading")}</p>;

  const open = p.lines.filter((l) => Number(l.quantityReceived) < Number(l.quantityOrdered));
  const remaining = p.payable - p.paidAmount;

  async function receive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lines = open
      .map((l) => ({
        lineId: l.id, quantity: Number(f.get(`q-${l.id}`) || 0),
        lotNumber: (f.get(`lot-${l.id}`) as string) || undefined, expiryDate: (f.get(`exp-${l.id}`) as string) || undefined,
      }))
      .filter((l) => l.quantity > 0);
    try {
      await api(`/purchases/${id}/receive`, { body: { lines } });
      setMsg({ ok: true, text: t("common.saved") });
      reload();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  }

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api(`/purchases/${id}/pay`, { body: { treasuryAccountId: f.get("treasuryAccountId"), amount: Number(f.get("amount")), reference: f.get("reference") || undefined } });
      setMsg({ ok: true, text: t("common.saved") });
      reload();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  }

  return (
    <>
      <div className="head">
        <h1>{t("pur.number")} {p.number}</h1>
        <span className={`badge ${STATUS_BADGE[p.status]}`}>{t(`pur.status.${p.status}` as Key)}</span>
      </div>
      {msg && <p className={msg.ok ? "success" : "error"} role="status">{msg.text}</p>}
      <div className="grid kpis">
        <div className="card kpi"><div className="label">{t("exp.supplier")}</div><div className="value" style={{ fontSize: 18 }}>{p.supplier?.name ?? "—"}</div><div className="sub">{p.site.name} · {date(p.orderedAt, locale)}</div></div>
        <div className="card kpi"><div className="label">TTC</div><div className="value num">{money(p.totalTtc, locale)}</div><div className="sub">{t("pur.freight")} {money(p.freightHt, locale)}</div></div>
        <div className="card kpi"><div className="label">{t("pur.paid")}</div><div className="value num">{money(p.paidAmount, locale)}</div><div className="sub">{t("pur.payable")} {money(p.payable, locale)}</div></div>
        <div className="card kpi accent"><div className="label">{t("pur.remaining")}</div><div className="value num">{money(Math.max(0, remaining), locale)}</div></div>
      </div>
      <section className="card">
        <form onSubmit={receive} className="stack">
          <table>
            <thead><tr><th>{t("prod.name")}</th><th className="end">{t("pur.ordered")}</th><th className="end">{t("pur.received")}</th><th className="end">{t("pur.unitCost")}</th>{open.length > 0 && <><th>{t("pur.toReceive")}</th><th>{t("stock.lot")}</th><th>{t("stock.expiry")}</th></>}</tr></thead>
            <tbody>
              {p.lines.map((l) => {
                const left = Number(l.quantityOrdered) - Number(l.quantityReceived);
                return (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.product.name}</strong> <span className="muted num">{l.product.sku}</span>
                      {Number(l.factor) !== 1 && <div className="muted" style={{ fontSize: 13 }}>1 {unitLabel(l.unit, locale)} = {Number(l.factor)} {unitLabel(l.product.baseUnit, locale)}</div>}
                    </td>
                    <td className="end num">{qty(l.quantityOrdered, locale)} {unitLabel(l.unit, locale)}</td>
                    <td className="end num">{qty(l.quantityReceived, locale)} {unitLabel(l.unit, locale)}</td>
                    <td className="end num">{money(l.unitCost, locale)}</td>
                    {open.length > 0 && (left > 0 ? (
                      <>
                        <td><input name={`q-${l.id}`} type="number" min={0} max={left} step="any" defaultValue={left} style={{ width: 100 }} /></td>
                        <td>{l.product.trackLots ? <input name={`lot-${l.id}`} required style={{ width: 110 }} /> : <span className="muted">—</span>}</td>
                        <td>{l.product.trackLots ? <input name={`exp-${l.id}`} type="date" required /> : <span className="muted">—</span>}</td>
                      </>
                    ) : <td colSpan={3} />)}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {open.length > 0 && <div><button className="primary">{t("pur.receive")}</button></div>}
        </form>
      </section>
      {p.status !== "ORDERED" && remaining > 0 && (
        <section className="card">
          <form className="stack" onSubmit={pay}>
            <h2>{t("pur.pay")}</h2>
            <div className="row">
              <label>{t("exp.paidFrom")}<select name="treasuryAccountId" required>{treasury?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
              <label>{t("common.amount")}<input name="amount" type="number" min={1} max={remaining} step={1} defaultValue={remaining} required /></label>
              <label>{t("acc.piece")}<input name="reference" /></label>
              <button className="accent" style={{ flex: "none" }}>{t("pur.pay")}</button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
