"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Frieze } from "@/components/Frieze";
import { LocaleSelect } from "@/components/LocaleSelect";
import { api, saveSession } from "@/lib/api";
import { useI18n, type Key } from "@/lib/i18n";

const SECTORS = ["FOOD_RETAIL", "GENERAL_RETAIL", "WAREHOUSE", "RESTAURANT", "PHARMACY", "CLINIC"] as const;
const REGIMES = ["ENTREPRENANT", "MICRO", "SIMPLIFIED", "NORMAL"] as const;

interface Company { id: string; name: string; role: string }
interface LoginResult { token: string; user: { fullName: string }; companies: Company[] }
interface RegisterResult { token: string; user: { fullName: string }; company: { id: string; name: string } }

export default function ConnexionPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<LoginResult | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") {
        const r = await api<LoginResult>("/auth/login", { body: { email: f.email, password: f.password }, auth: false });
        if (r.companies.length === 1) return open(r, r.companies[0]);
        setPending(r);
      } else {
        const r = await api<RegisterResult>("/auth/register", { body: { ...f, locale }, auth: false });
        saveSession({ token: r.token, fullName: r.user.fullName, companyId: r.company.id, companyName: r.company.name });
        router.replace("/tableau-de-bord");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function open(r: LoginResult, c: Company) {
    saveSession({ token: r.token, fullName: r.user.fullName, companyId: c.id, companyName: c.name });
    router.replace("/tableau-de-bord");
  }

  return (
    <div className="auth">
      <section className="hero">
        <div className="brand" style={{ fontSize: 28 }}>{t("appName")}</div>
        <div>
          <h1>{t("tagline")}</h1>
          <p style={{ opacity: 0.85, maxWidth: 460 }}>
            {t("sector.FOOD_RETAIL")} · {t("sector.PHARMACY")} · {t("sector.RESTAURANT")} · {t("sector.WAREHOUSE")}
          </p>
        </div>
        <div style={{ marginInline: -48, marginBottom: -48 }}><Frieze /></div>
      </section>
      <section className="panel">
        <div className="card">
          <div className="head" style={{ marginBottom: 18 }}>
            <h2>{pending ? t("auth.chooseCompany") : mode === "login" ? t("auth.login") : t("auth.register")}</h2>
            <LocaleSelect />
          </div>
          {pending ? (
            <div className="grid">
              {pending.companies.map((c) => (
                <button key={c.id} onClick={() => open(pending, c)}>{c.name}</button>
              ))}
            </div>
          ) : (
            <form className="stack" onSubmit={submit}>
              {mode === "register" && (
                <>
                  <label>{t("auth.fullName")}<input name="fullName" required minLength={2} autoComplete="name" /></label>
                  <label>{t("auth.companyName")}<input name="companyName" required minLength={2} /></label>
                  <label>{t("auth.sector")}
                    <select name="sector" defaultValue="FOOD_RETAIL">
                      {SECTORS.map((s) => <option key={s} value={s}>{t(`sector.${s}` as Key)}</option>)}
                    </select>
                  </label>
                  <label>{t("auth.regime")}
                    <select name="fiscalRegime" defaultValue="MICRO">
                      {REGIMES.map((s) => <option key={s} value={s}>{t(`regime.${s}` as Key)}</option>)}
                    </select>
                  </label>
                </>
              )}
              <label>{t("auth.email")}<input name="email" type="email" required autoComplete="email" /></label>
              <label>{t("auth.password")}<input name="password" type="password" required minLength={mode === "register" ? 8 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" disabled={busy}>{mode === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}</button>
              <p className="muted" style={{ margin: 0 }}>
                {mode === "login" ? t("auth.noAccount") : t("auth.hasAccount")}{" "}
                <a href="#" onClick={(e) => { e.preventDefault(); setError(null); setMode(mode === "login" ? "register" : "login"); }}>
                  {mode === "login" ? t("auth.register") : t("auth.login")}
                </a>
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
