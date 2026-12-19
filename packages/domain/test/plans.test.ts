import { describe, expect, it } from "vitest";
import { PLANS, canWrite, daysLeft, hasFeature, limitReached } from "../src/plans.ts";

const d = (s: string) => new Date(s);

describe("offres", () => {
  it("compte les jours d'essai restants", () => {
    expect(daysLeft(d("2026-12-20T00:00:00Z"), d("2026-12-19T12:00:00Z"))).toBe(1);
    expect(daysLeft(d("2026-12-01T00:00:00Z"), d("2026-12-19T12:00:00Z"))).toBe(0);
  });

  it("autorise l'écriture pendant l'essai, plus après", () => {
    const s = { status: "TRIALING" as const, trialEndsAt: d("2026-12-20T00:00:00Z"), currentPeriodEnd: null };
    expect(canWrite(s, d("2026-12-19T00:00:00Z"))).toBe(true);
    expect(canWrite(s, d("2026-12-20T00:00:01Z"))).toBe(false);
  });

  it("laisse 3 jours de grâce après la période payée", () => {
    const s = { status: "ACTIVE" as const, trialEndsAt: null, currentPeriodEnd: d("2026-12-31T00:00:00Z") };
    expect(canWrite(s, d("2027-01-02T00:00:00Z"))).toBe(true);
    expect(canWrite(s, d("2027-01-04T00:00:00Z"))).toBe(false);
    expect(canWrite({ ...s, status: "CANCELED" }, d("2026-12-01T00:00:00Z"))).toBe(false);
  });

  it("applique les limites et les fonctions", () => {
    expect(limitReached(PLANS.ESSENTIEL, "sites", 1)).toBe(1);
    expect(limitReached(PLANS.PRO, "sites", 1)).toBeNull();
    expect(limitReached(PLANS.ENTREPRISE, "products", 1_000_000)).toBeNull();
    expect(hasFeature(PLANS.ESSENTIEL, "reorder")).toBe(false);
    expect(hasFeature(PLANS.PRO, "advancedAccounting")).toBe(true);
  });
});
