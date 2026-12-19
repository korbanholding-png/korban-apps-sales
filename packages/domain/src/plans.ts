/**
 * Offres du SaaS : prix mensuel en F CFA et limites. `null` = illimité.
 * Les prix sont une proposition, à ajuster avant le lancement commercial.
 */
export type PlanCode = "ESSENTIEL" | "PRO" | "ENTREPRISE";
export type Feature = "advancedAccounting" | "reorder";
export type LimitKey = "users" | "sites" | "products";

export interface Plan {
  code: PlanCode;
  monthlyPrice: number;
  limits: Record<LimitKey, number | null>;
  features: Feature[];
}

export const PLANS: Record<PlanCode, Plan> = {
  ESSENTIEL: { code: "ESSENTIEL", monthlyPrice: 9_900, limits: { users: 2, sites: 1, products: 500 }, features: [] },
  PRO: {
    code: "PRO", monthlyPrice: 24_900,
    limits: { users: 10, sites: 3, products: 5_000 },
    features: ["advancedAccounting", "reorder"],
  },
  ENTREPRISE: {
    code: "ENTREPRISE", monthlyPrice: 59_900,
    limits: { users: null, sites: null, products: null },
    features: ["advancedAccounting", "reorder"],
  },
};

/** Essai gratuit sur l'offre Pro. */
export const TRIAL_DAYS = 14;
export const TRIAL_PLAN: PlanCode = "PRO";
/** Remise pour un paiement annuel : 12 mois au prix de 10. */
export const annualPrice = (p: Plan) => p.monthlyPrice * 10;

export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";

export interface SubscriptionState {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
}

const DAY = 86_400_000;

/** Jours entiers restants avant une date (0 si dépassée). */
export function daysLeft(until: Date | null, now: Date): number {
  if (!until) return 0;
  return Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY));
}

/**
 * L'abonnement permet-il d'écrire ? Essai en cours, ou période payée en cours.
 * Après échéance : 3 jours de grâce, puis lecture seule (les données restent consultables et exportables).
 */
export const GRACE_DAYS = 3;
export function canWrite(s: SubscriptionState, now: Date): boolean {
  if (s.status === "CANCELED") return false;
  const end = s.status === "TRIALING" ? s.trialEndsAt : s.currentPeriodEnd;
  if (!end) return false;
  return now.getTime() < end.getTime() + (s.status === "TRIALING" ? 0 : GRACE_DAYS * DAY);
}

/** Vérifie une limite : renvoie null si autorisé, sinon la limite atteinte. */
export function limitReached(plan: Plan, key: LimitKey, current: number, adding = 1): number | null {
  const max = plan.limits[key];
  return max !== null && current + adding > max ? max : null;
}

export const hasFeature = (plan: Plan, f: Feature) => plan.features.includes(f);
