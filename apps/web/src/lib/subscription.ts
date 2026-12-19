"use client";

export type PlanCode = "ESSENTIEL" | "PRO" | "ENTREPRISE";
export type LimitKey = "users" | "sites" | "products";
export interface PlanInfo {
  code: PlanCode; monthlyPrice: number; annualPrice: number;
  limits: Record<LimitKey, number | null>; features: Array<"advancedAccounting" | "reorder">;
}
export interface Subscription {
  plan: PlanCode;
  status: "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";
  trialEndsAt: string | null; trialDaysLeft: number | null;
  currentPeriodEnd: string | null; periodDaysLeft: number | null;
  canWrite: boolean;
  usage: Record<LimitKey, number>;
  limits: Record<LimitKey, number | null>;
  plans: PlanInfo[];
  payments: Array<{ id: string; plan: PlanCode; months: number; amount: number; method: string; reference: string | null; periodStart: string; periodEnd: string }>;
}
export const PLAN_NAMES: Record<PlanCode, string> = { ESSENTIEL: "Essentiel", PRO: "Pro", ENTREPRISE: "Entreprise" };
