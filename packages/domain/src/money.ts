/**
 * Montants en francs CFA (XOF), toujours en entiers : le franc CFA n'a pas de subdivision.
 * Taux de TVA exprimés en points de base (1800 = 18 %) pour éviter les flottants.
 */
export type Xof = number;
export type VatRateBp = number;

export const VAT_STANDARD_CI: VatRateBp = 1800;

export function assertXof(amount: number, label = "montant"): asserts amount is Xof {
  if (!Number.isSafeInteger(amount)) {
    throw new Error(`${label} doit être un entier en F CFA, reçu ${amount}`);
  }
}

/** Arrondi commercial au franc le plus proche (0,5 vers le haut). */
export function roundXof(value: number): Xof {
  return Math.sign(value) * Math.round(Math.abs(value));
}

export interface DocumentLineInput {
  label: string;
  quantity: number;
  /** Prix unitaire, HT ou TTC selon `pricesIncludeVat` du document. */
  unitPrice: Xof;
  vatRate: VatRateBp;
  /** Remise sur la ligne, en F CFA, dans la même base que le prix. */
  discount?: Xof;
}

export interface VatBreakdown {
  rate: VatRateBp;
  baseHt: Xof;
  vat: Xof;
}

export interface DocumentTotals {
  lines: Array<DocumentLineInput & { amount: Xof }>;
  totalHt: Xof;
  totalVat: Xof;
  totalTtc: Xof;
  vatByRate: VatBreakdown[];
}

/**
 * Calcule les totaux d'une facture ou d'un ticket.
 * La TVA est calculée par taux sur le cumul des lignes (et non ligne par ligne),
 * ce qui évite les écarts d'arrondi entre le détail et le total.
 */
export function computeDocumentTotals(
  lines: DocumentLineInput[],
  pricesIncludeVat: boolean,
): DocumentTotals {
  const computed = lines.map((line) => {
    if (!(line.quantity > 0)) throw new Error(`Quantité invalide pour « ${line.label} »`);
    assertXof(line.unitPrice, `prix de « ${line.label} »`);
    const discount = line.discount ?? 0;
    assertXof(discount, `remise de « ${line.label} »`);
    const amount = roundXof(line.quantity * line.unitPrice) - discount;
    if (amount < 0) throw new Error(`La remise dépasse le montant de « ${line.label} »`);
    return { ...line, amount };
  });

  const byRate = new Map<VatRateBp, Xof>();
  for (const line of computed) {
    byRate.set(line.vatRate, (byRate.get(line.vatRate) ?? 0) + line.amount);
  }

  const vatByRate: VatBreakdown[] = [...byRate.entries()]
    .sort(([a], [b]) => b - a)
    .map(([rate, sum]) => {
      if (pricesIncludeVat) {
        const baseHt = roundXof((sum * 10000) / (10000 + rate));
        return { rate, baseHt, vat: sum - baseHt };
      }
      return { rate, baseHt: sum, vat: roundXof((sum * rate) / 10000) };
    });

  const totalHt = vatByRate.reduce((s, v) => s + v.baseHt, 0);
  const totalVat = vatByRate.reduce((s, v) => s + v.vat, 0);
  return { lines: computed, totalHt, totalVat, totalTtc: totalHt + totalVat, vatByRate };
}
