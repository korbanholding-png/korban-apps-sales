import { describe, expect, it } from "vitest";
import {
  ACCOUNTS,
  assertBalanced,
  computeDocumentTotals,
  customerReceiptEntry,
  expenseEntry,
  purchaseEntry,
  saleEntry,
  saleReturnEntry,
  stockVariationEntry,
  vatSettlementEntry,
} from "../src/index.ts";

const totals = computeDocumentTotals(
  [{ label: "Chips", quantity: 24, unitPrice: 500, vatRate: 1800 }],
  false,
);

describe("écritures SYSCOHADA", () => {
  it("vente à crédit : D 411 / C 701 et 4431", () => {
    const e = saleEntry({
      date: "2026-12-19", pieceRef: "FA-1", kind: "marchandises",
      vatByRate: totals.vatByRate, debitAccount: ACCOUNTS.clients, customerId: "c1",
    });
    expect(e.journal).toBe("VT");
    expect(e.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["411", 14160, 0],
      ["701", 0, 12000],
      ["4431", 0, 2160],
    ]);
    expect(e.lines[0]?.thirdPartyId).toBe("c1");
  });

  it("vente de services : C 706 et 4432", () => {
    const e = saleEntry({
      date: "2026-12-19", pieceRef: "FA-2", kind: "services",
      vatByRate: [{ rate: 1800, baseHt: 1000, vat: 180 }], debitAccount: ACCOUNTS.caisse,
    });
    expect(e.lines.map((l) => l.account)).toEqual(["571", "706", "4432"]);
  });

  it("avoir : contrepasse la vente", () => {
    const e = saleReturnEntry({
      date: "2026-12-20", pieceRef: "AV-1", kind: "marchandises",
      vatByRate: totals.vatByRate, debitAccount: ACCOUNTS.clients,
    });
    expect(e.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["411", 0, 14160],
      ["701", 12000, 0],
      ["4431", 2160, 0],
    ]);
  });

  it("achat avec transport et douane, lignes nulles retirées", () => {
    const e = purchaseEntry({
      date: "2026-12-19", pieceRef: "BR-1", goodsHt: 100000, freightHt: 5000,
      vatOnGoods: 18000, vatOnFreight: 900, customsDuties: 7000,
    });
    expect(e.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["601", 107000, 0],
      ["6015", 5000, 0],
      ["4452", 18000, 0],
      ["4453", 900, 0],
      ["401", 0, 123900],
      ["4426", 0, 7000],
    ]);
  });

  it("charge payée en Mobile Money : journal de trésorerie, classe 6 imposée", () => {
    const e = expenseEntry({
      date: "2026-12-19", pieceRef: "CH-1", expenseAccount: "622", amountHt: 150000,
      creditAccount: "551", label: "Loyer décembre",
    });
    expect(e.journal).toBe("TR");
    expect(() =>
      expenseEntry({ date: "2026-12-19", pieceRef: "CH-2", expenseAccount: "411", amountHt: 1, creditAccount: "571", label: "x" }),
    ).toThrow(/classe 6/);
  });

  it("encaissement client", () => {
    const e = customerReceiptEntry({ date: "2026-12-21", pieceRef: "RC-1", amount: 14160, treasuryAccount: "551" });
    expect(e.lines.map((l) => l.account)).toEqual(["551", "411"]);
  });

  it("variation de stock dans les deux sens, rien si nulle", () => {
    expect(stockVariationEntry({ date: "2026-12-31", pieceRef: "INV", openingValue: 100, closingValue: 150 })?.lines[0]?.account).toBe("311");
    expect(stockVariationEntry({ date: "2026-12-31", pieceRef: "INV", openingValue: 150, closingValue: 100 })?.lines[0]?.account).toBe("6031");
    expect(stockVariationEntry({ date: "2026-12-31", pieceRef: "INV", openingValue: 100, closingValue: 100 })).toBeNull();
  });

  it("centralisation TVA : TVA due ou crédit", () => {
    const due = vatSettlementEntry({ date: "2026-12-31", pieceRef: "2026-12", collected: { "4431": 5000 }, deductible: { "4452": 3000 } });
    expect(due!.lines.at(-1)).toMatchObject({ account: "4441", credit: 2000 });
    const credit = vatSettlementEntry({ date: "2026-12-31", pieceRef: "2026-12", collected: { "4431": 1000 }, deductible: { "4452": 3000 } });
    expect(credit!.lines.at(-1)).toMatchObject({ account: "4449", debit: 2000 });
  });

  it("impute le crédit de TVA reporté sur la TVA due du mois suivant", () => {
    const partial = vatSettlementEntry({ date: "2027-01-31", pieceRef: "2027-01", collected: { "4431": 5000 }, deductible: { "4452": 1000 }, carriedCredit: 2500 })!;
    expect(partial.lines.find((l) => l.account === "4449")).toMatchObject({ credit: 2500 });
    expect(partial.lines.find((l) => l.account === "4441")).toMatchObject({ credit: 1500 });
    const full = vatSettlementEntry({ date: "2027-01-31", pieceRef: "2027-01", collected: { "4431": 5000 }, deductible: {}, carriedCredit: 9000 })!;
    expect(full.lines.find((l) => l.account === "4449")).toMatchObject({ credit: 5000 });
    expect(full.lines.find((l) => l.account === "4441")).toBeUndefined();
    expect(vatSettlementEntry({ date: "2027-01-31", pieceRef: "2027-01", collected: {}, deductible: {} })).toBeNull();
  });

  it("refuse une écriture déséquilibrée", () => {
    expect(() =>
      assertBalanced({
        journal: "OD", date: "2026-12-19", pieceRef: "X", label: "x",
        lines: [
          { account: "601", label: "x", debit: 100, credit: 0 },
          { account: "401", label: "x", debit: 0, credit: 90 },
        ],
      }),
    ).toThrow(/déséquilibrée/);
  });
});
