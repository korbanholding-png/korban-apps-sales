"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n, type Key } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

interface Member { id: string; role: string; fullName: string; email: string; sites: Array<{ id: string; name: string }> }
interface Site { id: string; name: string }
const ROLES = ["SITE_MANAGER", "STOREKEEPER", "CASHIER", "ACCOUNTANT"] as const;

export default function TeamPage() {
  const { t } = useI18n();
  const { data, error, reload } = useApi<Member[]>("/team/members");
  const { data: sites } = useApi<Site[]>("/sites");
  const [form, setForm] = useState({ fullName: "", email: "", password: "", role: "CASHIER", siteId: "" });
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setFailure(null); setDone(false);
    try {
      await api("/team/members", {
        body: {
          fullName: form.fullName, email: form.email, role: form.role,
          password: form.password || undefined, siteIds: form.siteId ? [form.siteId] : [],
        },
      });
      setForm({ fullName: "", email: "", password: "", role: "CASHIER", siteId: "" });
      setDone(true);
      reload();
    } catch (err) {
      setFailure((err as Error).message);
    }
  }

  async function remove(id: string) {
    if (confirm !== id) return setConfirm(id);
    setConfirm(null);
    try {
      await api(`/team/members/${id}`, { method: "DELETE" });
      reload();
    } catch (err) {
      setFailure((err as Error).message);
    }
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <div className="head"><h1>{t("team.title")}</h1></div>
      {error && <p className="error">{error}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {done && <p className="notice ok" role="status">{t("team.added")}</p>}
      <section className="card">
        <table>
          <thead><tr><th>{t("team.name")}</th><th>{t("team.email")}</th><th>{t("team.role")}</th><th>{t("team.sites")}</th><th /></tr></thead>
          <tbody>
            {(data ?? []).map((m) => (
              <tr key={m.id}>
                <td><strong>{m.fullName}</strong></td>
                <td>{m.email}</td>
                <td><span className={`badge${m.role === "OWNER" ? "" : " soft"}`}>{t(`role.${m.role}` as Key)}</span></td>
                <td>{m.sites.length ? m.sites.map((s) => s.name).join(", ") : <span className="muted">{t("team.allSites")}</span>}</td>
                <td className="end">
                  {m.role !== "OWNER" && (
                    <button className={confirm === m.id ? "accent" : ""} onClick={() => remove(m.id)}>
                      {t(confirm === m.id ? "team.confirmRemove" : "team.remove")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <form className="card" onSubmit={add}>
        <h2>{t("team.add")}</h2>
        <div className="row">
          <label>{t("team.name")}<input required minLength={2} value={form.fullName} onChange={set("fullName")} /></label>
          <label>{t("team.email")}<input required type="email" value={form.email} onChange={set("email")} /></label>
          <label>{t("team.password")}<input type="text" minLength={8} value={form.password} onChange={set("password")} placeholder={t("team.passwordHint")} /></label>
          <label>{t("team.role")}
            <select value={form.role} onChange={set("role")}>
              {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}` as Key)}</option>)}
            </select>
          </label>
          <label>{t("team.sites")}
            <select value={form.siteId} onChange={set("siteId")}>
              <option value="">{t("team.allSites")}</option>
              {(sites ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button className="primary" type="submit">{t("team.add")}</button>
        </div>
      </form>
    </>
  );
}
