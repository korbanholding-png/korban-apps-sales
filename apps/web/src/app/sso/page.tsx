"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, saveSession } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

interface SsoResult { token: string; user: { fullName: string }; company: { id: string; name: string } }

/**
 * Arrivée depuis une plateforme partenaire : /sso#token=… (le jeton reste dans
 * le fragment, qui n'est jamais envoyé aux serveurs ni écrit dans leurs journaux).
 */
export default function SsoPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setError(t("sso.missing"));
      return;
    }
    api<SsoResult>("/auth/sso", { body: { token }, auth: false }).then(
      (r) => {
        saveSession({ token: r.token, fullName: r.user.fullName, companyId: r.company.id, companyName: r.company.name });
        router.replace("/tableau-de-bord");
      },
      (e: Error) => setError(e.message),
    );
  }, [router, t]);

  return (
    <main className="content" style={{ maxWidth: 520, margin: "15vh auto", textAlign: "center" }}>
      <h1>{t("appName")}</h1>
      {error
        ? <><p className="error" role="alert">{error}</p><p><Link href="/connexion">{t("sso.login")}</Link></p></>
        : <p role="status">{t("sso.opening")}</p>}
    </main>
  );
}
