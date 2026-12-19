"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Frieze } from "@/components/Frieze";
import { LocaleSelect } from "@/components/LocaleSelect";
import { clearSession, getSession, type Session } from "@/lib/api";
import { useI18n, type Key } from "@/lib/i18n";
import type { Subscription } from "@/lib/subscription";
import { useApi } from "@/lib/useApi";

const NAV: Array<[href: string, key: Key]> = [
  ["/tableau-de-bord", "nav.dashboard"],
  ["/ventes", "nav.sales"],
  ["/achats", "nav.purchases"],
  ["/produits", "nav.products"],
  ["/stock", "nav.stock"],
  ["/charges", "nav.expenses"],
  ["/comptabilite", "nav.accounting"],
  ["/equipe", "nav.team"],
  ["/abonnement", "nav.subscription"],
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const { data: sub } = useApi<Subscription>(session ? "/subscription" : null);

  useEffect(() => {
    const s = getSession();
    if (!s) router.replace("/connexion");
    else setSession(s);
  }, [router]);

  if (!session) return null;

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Navigation">
        <div className="brand">{t("appName")}</div>
        <div className="company">{session.companyName}</div>
        {NAV.map(([href, key]) => (
          <Link key={href} href={href} aria-current={pathname.startsWith(href) ? "page" : undefined}>{t(key)}</Link>
        ))}
        <div className="bottom">
          <LocaleSelect />
          <button className="link" onClick={() => { clearSession(); router.replace("/connexion"); }}>{t("nav.logout")}</button>
        </div>
      </nav>
      <div className="main">
        <Frieze />
        <main className="content">
          {sub && !pathname.startsWith("/abonnement") && (!sub.canWrite || (sub.trialDaysLeft !== null && sub.trialDaysLeft <= 7)) && (
            <p className={`notice no-print sub-banner${sub.canWrite ? " ok" : ""}`} role="status">
              {sub.canWrite ? t("sub.bannerTrial").replace("{n}", String(sub.trialDaysLeft)) : t("sub.bannerExpired")}{" "}
              <Link href="/abonnement"><strong>{t("sub.renew")}</strong></Link>
            </p>
          )}
          <div className="print-only">{session.companyName} · {new Date().toLocaleDateString()}</div>
          {children}
        </main>
      </div>
    </div>
  );
}
