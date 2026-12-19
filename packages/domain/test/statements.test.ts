import { describe, expect, it } from "vitest";
import { balanceSheet, incomeStatement, netResult } from "../src/statements.ts";

// Supérette sur un exercice : capital 1 000 000 versé en banque, achats, ventes, charges, stock final.
const balances = {
  "101": -1_000_000,
  "521": 1_000_000 - 236_000 + 100_000,
  "5711": 354_000 - 100_000 - 60_000,
  "601": 800_000,
  "4452": 0,
  "4441": -90_000, // TVA due après centralisation
  "401": -708_000, // fournisseur : 944 000 TTC − 236 000 réglés
  "311": 150_000,
  "6031": -150_000,
  "701": -1_500_000,
  "411": 1_416_000 - 354_000 - 112_000,
  "622": 60_000,
  "661": 200_000,
  "422": -200_000,
  "4449": 0,
  "891": 50_000,
  "447": -50_000,
  "4431": 0,
  "6052": 1_000,
  "4454": 180,
  "5521": 0,
} as Record<string, number>;
// Équilibre : ajuster la banque pour que la somme des soldes soit nulle.
const sum = Object.values(balances).reduce((s, v) => s + v, 0);
balances["521"] -= sum;

describe("Compte de résultat SYSCOHADA", () => {
  const is = incomeStatement(balances);
  const v = (ref: string) => is.lines.find((l) => l.ref === ref)!.amount;
  it("calcule les soldes intermédiaires", () => {
    expect(v("TA")).toBe(1_500_000);
    expect(v("RA")).toBe(800_000);
    expect(v("RB")).toBe(-150_000);
    expect(v("XA")).toBe(850_000);
    expect(v("XB")).toBe(1_500_000);
    expect(v("RE")).toBe(1_000);
    expect(v("RH")).toBe(60_000);
    expect(v("XC")).toBe(850_000 - 1_000 - 60_000);
    expect(v("XD")).toBe(789_000 - 200_000);
    expect(v("RS")).toBe(50_000);
    expect(v("XI")).toBe(539_000);
  });
  it("retrouve le solde des comptes de gestion", () => {
    expect(is.net).toBe(netResult(balances));
    expect(is.unmapped).toBe(0);
  });
});

describe("Bilan SYSCOHADA", () => {
  const bs = balanceSheet(balances);
  const a = (ref: string) => bs.assets.find((l) => l.ref === ref)!.amount;
  const p = (ref: string) => bs.liabilities.find((l) => l.ref === ref)!.amount;
  it("équilibre l'actif et le passif", () => {
    expect(bs.gap).toBe(0);
    expect(bs.totalAssets).toBe(bs.totalLiabilities);
  });
  it("classe stocks, créances, trésorerie et dettes", () => {
    expect(a("BB")).toBe(150_000);
    expect(a("BI")).toBe(950_000);
    expect(a("BJ")).toBe(180);
    expect(a("BS")).toBe(balances["521"]! + balances["5711"]!);
    expect(p("CA")).toBe(1_000_000);
    expect(p("CJ")).toBe(539_000);
    expect(p("DJ")).toBe(708_000);
    expect(p("DK")).toBe(90_000 + 200_000 + 50_000);
  });
  it("met un client créditeur au passif et une banque créditrice en trésorerie-passif", () => {
    const b2 = { ...balances, "411": -10_000, "5711": balances["5711"]! + 10_000 + balances["411"]! };
    const s2 = balanceSheet(b2);
    expect(s2.liabilities.find((l) => l.ref === "DI")!.amount).toBe(10_000);
    expect(s2.gap).toBe(0);
  });
});
