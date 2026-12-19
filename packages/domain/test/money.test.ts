import { describe, expect, it } from "vitest";
import { computeDocumentTotals, VAT_STANDARD_CI } from "../src/index.ts";

describe("computeDocumentTotals", () => {
  it("calcule la facture d'exemple des maquettes (prix HT, TVA 18 %)", () => {
    const t = computeDocumentTotals(
      [
        { label: "Chips piment 150 g", quantity: 24, unitPrice: 500, vatRate: VAT_STANDARD_CI },
        { label: "Jus de bissap 1 L", quantity: 12, unitPrice: 1000, vatRate: VAT_STANDARD_CI },
        { label: "Biscuits coco", quantity: 10, unitPrice: 750, vatRate: VAT_STANDARD_CI },
      ],
      false,
    );
    expect(t.totalHt).toBe(31500);
    expect(t.totalVat).toBe(5670);
    expect(t.totalTtc).toBe(37170);
  });

  it("extrait la TVA de prix TTC de caisse sans écart d'arrondi", () => {
    const t = computeDocumentTotals(
      [
        { label: "Chips", quantity: 3, unitPrice: 500, vatRate: 1800 },
        { label: "Savon", quantity: 1, unitPrice: 400, vatRate: 1800 },
      ],
      true,
    );
    expect(t.totalTtc).toBe(1900);
    expect(t.totalHt + t.totalVat).toBe(1900);
    expect(t.totalHt).toBe(1610);
  });

  it("sépare les taux et gère les produits exonérés", () => {
    const t = computeDocumentTotals(
      [
        { label: "Médicament", quantity: 2, unitPrice: 1500, vatRate: 0 },
        { label: "Jouet", quantity: 1, unitPrice: 10000, vatRate: 1800 },
      ],
      false,
    );
    expect(t.vatByRate).toEqual([
      { rate: 1800, baseHt: 10000, vat: 1800 },
      { rate: 0, baseHt: 3000, vat: 0 },
    ]);
  });

  it("applique les remises de ligne et refuse une remise excessive", () => {
    const t = computeDocumentTotals(
      [{ label: "Jouet", quantity: 2, unitPrice: 5000, vatRate: 1800, discount: 1000 }],
      false,
    );
    expect(t.totalHt).toBe(9000);
    expect(() =>
      computeDocumentTotals([{ label: "X", quantity: 1, unitPrice: 100, vatRate: 0, discount: 200 }], false),
    ).toThrow(/remise/);
  });

  it("refuse les montants non entiers", () => {
    expect(() =>
      computeDocumentTotals([{ label: "X", quantity: 1, unitPrice: 10.5, vatRate: 0 }], false),
    ).toThrow(/entier/);
  });
});
