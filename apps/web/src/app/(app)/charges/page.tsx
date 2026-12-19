"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ExportBar } from "@/components/ExportBar";
import { Toggle } from "@/components/Toggle";
import { api } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Category { id: string; name: string; accountCode: string; vatRateBp: number }
interface Expense { id: string; label: string; amountHt: number; vat: number; spentOn: string; treasuryAccountId: string | null; category: { name: string; accountCode: string } }
interface Treasury { id: string; name: string }
interface Supplier { id: string; name: string }

export default function ExpensesPage() {
  const { t, locale } = useI18n();
  const { data, error, reload } = useApi<Expense[]>("/expenses");
  const total = data?.reduce((s, e) => s + e.amountHt, 0) ?? 0;
  return (
    <>
      <div className="head">
        <h1>{t("nav.expenses")}</h1>
        <ExportBar
          fileName="charges" title={t("nav.expenses")} rows={data ?? []}
          columns={[
            { header: t("common.date"), value: (e) => e.spentOn.slice(0, 10), width: 12 },
            { header: t("common.label"), value: (e) => e.label, width: 36 },
            { header: t("exp.category"), value: (e) => e.category.name, width: 22 },
            { header: t("acc.account"), value: (e) => e.category.accountCode, width: 10 },
            { header: "HT", value: (e) => e.amountHt, numeric: true },
            { header: t("prod.vat"), value: (e) => e.vat, numeric: true },
          ]}
        />
      </div>
      <Toggle label={t("exp.new")}>{(close) => <ExpenseForm onDone={() => { close(); reload(); }} onCancel={close} />}</Toggle>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <table>
          <thead><tr><th>{t("common.date")}</th><th>{t("common.label")}</th><th>{t("exp.category")}</th><th className="end">HT</th><th className="end">{t("prod.vat")}</th><th /></tr></thead>
          <tbody>
            {data?.map((e) => (
              <tr key={e.id}>
                <td className="num">{date(e.spentOn, locale)}</td>
                <td>{e.label}</td>
                <td>{e.category.name} <span className="muted num">{e.category.accountCode}</span></td>
                <td className="end num">{money(e.amountHt, locale)}</td>
                <td className="end num">{money(e.vat, locale)}</td>
                <td>{e.treasuryAccountId ? null : <span className="badge warn">{t("exp.unpaid")}</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}><strong>{t("common.total")}</strong></td><td className="end num"><strong>{money(total, locale)}</strong></td><td colSpan={2} /></tr></tfoot>
        </table>
      </section>
    </>
  );
}

function ExpenseForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const { data: categories } = useApi<Category[]>("/expense-categories");
  const { data: treasury } = useApi<Treasury[]>("/treasury-accounts");
  const { data: suppliers } = useApi<Supplier[]>("/suppliers");
  const [from, setFrom] = useState("");
  useEffect(() => { if (treasury?.length) setFrom((f) => f || treasury[0].id); }, [treasury]);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api("/expenses", {
        body: {
          categoryId: f.get("categoryId"), label: f.get("label"), amountHt: Number(f.get("amountHt")),
          date: f.get("date") || undefined,
          treasuryAccountId: from || undefined,
          supplierId: f.get("supplierId") || undefined,
        },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("exp.new")}</h2>
      <div className="row">
        <label>{t("exp.category")}
          <select name="categoryId" required>{categories?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.accountCode})</option>)}</select>
        </label>
        <label>{t("common.label")}<input name="label" required minLength={2} /></label>
        <label>{t("exp.amountHt")}<input name="amountHt" type="number" min={1} step={1} required /></label>
        <label>{t("common.date")}<input name="date" type="date" /></label>
      </div>
      <div className="row">
        <label>{t("exp.paidFrom")}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {treasury?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="">{t("exp.unpaid")}</option>
          </select>
        </label>
        <label>{t("exp.supplier")}
          <select name="supplierId" required={!from}>
            <option value="">—</option>
            {suppliers?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" onClick={onCancel} style={{ flex: "none" }}>{t("common.cancel")}</button>
        <button className="primary" style={{ flex: "none" }}>{t("common.save")}</button>
      </div>
    </form>
  );
}
