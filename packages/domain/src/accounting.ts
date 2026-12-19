import { assertXof, type VatBreakdown, type Xof } from "./money.ts";

/**
 * Comptes du plan SYSCOHADA révisé utilisés par les écritures automatiques.
 * Les sous-comptes (par caisse, banque, opérateur Mobile Money, client, fournisseur)
 * sont créés au paramétrage du dossier ; ceux-ci sont les comptes par défaut.
 */
export const ACCOUNTS = {
  stockMarchandises: "311",
  fournisseurs: "401",
  clients: "411",
  personnelRemunerations: "422",
  securiteSociale: "431",
  tvaDue: "4441",
  creditTva: "4449",
  tvaFactureeVentes: "4431",
  tvaFactureePrestations: "4432",
  tvaRecuperableImmobilisations: "4451",
  tvaRecuperableAchats: "4452",
  tvaRecuperableTransport: "4453",
  tvaRecuperableServices: "4454",
  etatDroitsDouane: "4426",
  banque: "521",
  monnaieElectronique: "55",
  caisse: "571",
  virementsDeFonds: "585",
  achatsMarchandises: "601",
  fraisSurAchats: "6015",
  rrrObtenus: "6019",
  variationStocksMarchandises: "6031",
  fraisMonnaieElectronique: "6317",
  remunerationsPersonnel: "661",
  chargesSociales: "664",
  ventesMarchandises: "701",
  rrrAccordes: "7019",
  ventesProduitsFinis: "702",
  servicesVendus: "706",
} as const;

export type JournalCode = "VT" | "AC" | "TR" | "OD" | "AN";

export interface EntryLine {
  account: string;
  /** Compte de tiers (client, fournisseur) pour les grands livres auxiliaires. */
  thirdPartyId?: string;
  label: string;
  debit: Xof;
  credit: Xof;
}

export interface JournalEntry {
  journal: JournalCode;
  date: string; // AAAA-MM-JJ
  pieceRef: string;
  label: string;
  lines: EntryLine[];
}

export function assertBalanced(entry: JournalEntry): void {
  let debit = 0;
  let credit = 0;
  for (const line of entry.lines) {
    assertXof(line.debit, "débit");
    assertXof(line.credit, "crédit");
    if (line.debit < 0 || line.credit < 0) throw new Error("Montants négatifs interdits");
    if (line.debit > 0 && line.credit > 0) {
      throw new Error(`Ligne ${line.account} à la fois au débit et au crédit`);
    }
    debit += line.debit;
    credit += line.credit;
  }
  if (entry.lines.length < 2) throw new Error("Une écriture compte au moins deux lignes");
  if (debit !== credit) {
    throw new Error(`Écriture ${entry.pieceRef} déséquilibrée : débit ${debit}, crédit ${credit}`);
  }
  if (debit === 0) throw new Error(`Écriture ${entry.pieceRef} à zéro`);
}

function finalize(entry: JournalEntry): JournalEntry {
  const lines = entry.lines.filter((l) => l.debit !== 0 || l.credit !== 0);
  const result = { ...entry, lines };
  assertBalanced(result);
  return result;
}

const dr = (account: string, label: string, amount: Xof, thirdPartyId?: string): EntryLine => ({
  account, label, debit: amount, credit: 0, ...(thirdPartyId ? { thirdPartyId } : {}),
});
const cr = (account: string, label: string, amount: Xof, thirdPartyId?: string): EntryLine => ({
  account, label, debit: 0, credit: amount, ...(thirdPartyId ? { thirdPartyId } : {}),
});

export type SaleKind = "marchandises" | "produitsFinis" | "services";

const SALE_ACCOUNTS: Record<SaleKind, { revenue: string; vat: string }> = {
  marchandises: { revenue: ACCOUNTS.ventesMarchandises, vat: ACCOUNTS.tvaFactureeVentes },
  produitsFinis: { revenue: ACCOUNTS.ventesProduitsFinis, vat: ACCOUNTS.tvaFactureeVentes },
  services: { revenue: ACCOUNTS.servicesVendus, vat: ACCOUNTS.tvaFactureePrestations },
};

export interface SaleInput {
  date: string;
  pieceRef: string;
  kind: SaleKind;
  vatByRate: VatBreakdown[];
  /** Compte débité : 411 pour une vente à crédit, compte de trésorerie pour un comptant. */
  debitAccount: string;
  customerId?: string;
  label?: string;
}

/** Vente (facture ou ticket) : D 411/trésorerie, C 70x (HT) et 443x (TVA). */
export function saleEntry(input: SaleInput): JournalEntry {
  const { revenue, vat } = SALE_ACCOUNTS[input.kind];
  const ht = input.vatByRate.reduce((s, v) => s + v.baseHt, 0);
  const tva = input.vatByRate.reduce((s, v) => s + v.vat, 0);
  const label = input.label ?? `Vente ${input.pieceRef}`;
  return finalize({
    journal: "VT",
    date: input.date,
    pieceRef: input.pieceRef,
    label,
    lines: [
      dr(input.debitAccount, label, ht + tva, input.customerId),
      cr(revenue, label, ht),
      cr(vat, label, tva),
    ],
  });
}

/** Avoir ou retour client : contrepassation de la vente. */
export function saleReturnEntry(input: SaleInput): JournalEntry {
  const sale = saleEntry(input);
  return finalize({
    ...sale,
    label: input.label ?? `Avoir ${input.pieceRef}`,
    lines: sale.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
  });
}

export interface PurchaseInput {
  date: string;
  pieceRef: string;
  supplierId?: string;
  /** Marchandises HT. */
  goodsHt: Xof;
  /** Frais accessoires d'achat HT (transport, manutention). */
  freightHt?: Xof;
  vatOnGoods: Xof;
  vatOnFreight?: Xof;
  customsDuties?: Xof;
  /** 401 par défaut ; un compte de trésorerie pour un achat payé comptant. */
  creditAccount?: string;
  label?: string;
}

/** Achat de marchandises : D 601, 6015, 4452, 4453 ; C 401 (TTC) et 4426 (douane). */
export function purchaseEntry(input: PurchaseInput): JournalEntry {
  const freight = input.freightHt ?? 0;
  const vatFreight = input.vatOnFreight ?? 0;
  const duties = input.customsDuties ?? 0;
  const label = input.label ?? `Achat ${input.pieceRef}`;
  const supplierTotal = input.goodsHt + freight + input.vatOnGoods + vatFreight;
  return finalize({
    journal: "AC",
    date: input.date,
    pieceRef: input.pieceRef,
    label,
    lines: [
      dr(ACCOUNTS.achatsMarchandises, label, input.goodsHt + duties),
      dr(ACCOUNTS.fraisSurAchats, label, freight),
      dr(ACCOUNTS.tvaRecuperableAchats, label, input.vatOnGoods),
      dr(ACCOUNTS.tvaRecuperableTransport, label, vatFreight),
      cr(input.creditAccount ?? ACCOUNTS.fournisseurs, label, supplierTotal, input.supplierId),
      cr(ACCOUNTS.etatDroitsDouane, label, duties),
    ],
  });
}

export interface ExpenseInput {
  date: string;
  pieceRef: string;
  /** Compte de charge de classe 6 lié à la catégorie (ex. 622 locations). */
  expenseAccount: string;
  amountHt: Xof;
  vat?: Xof;
  /** 401 si à payer, sinon compte de trésorerie. */
  creditAccount: string;
  supplierId?: string;
  label: string;
}

/** Charge hors achats de marchandises : D 6xx et 4454 ; C 401 ou trésorerie. */
export function expenseEntry(input: ExpenseInput): JournalEntry {
  if (!input.expenseAccount.startsWith("6")) {
    throw new Error(`Le compte de charge doit être en classe 6, reçu ${input.expenseAccount}`);
  }
  const vat = input.vat ?? 0;
  return finalize({
    journal: input.creditAccount === ACCOUNTS.fournisseurs ? "AC" : "TR",
    date: input.date,
    pieceRef: input.pieceRef,
    label: input.label,
    lines: [
      dr(input.expenseAccount, input.label, input.amountHt),
      dr(ACCOUNTS.tvaRecuperableServices, input.label, vat),
      cr(input.creditAccount, input.label, input.amountHt + vat, input.supplierId),
    ],
  });
}

export interface SettlementInput {
  date: string;
  pieceRef: string;
  amount: Xof;
  treasuryAccount: string;
  thirdPartyId?: string;
  label?: string;
}

/** Encaissement d'un client : D trésorerie, C 411. */
export function customerReceiptEntry(input: SettlementInput): JournalEntry {
  const label = input.label ?? `Règlement client ${input.pieceRef}`;
  return finalize({
    journal: "TR",
    date: input.date,
    pieceRef: input.pieceRef,
    label,
    lines: [
      dr(input.treasuryAccount, label, input.amount),
      cr(ACCOUNTS.clients, label, input.amount, input.thirdPartyId),
    ],
  });
}

/** Règlement d'un fournisseur : D 401, C trésorerie. */
export function supplierPaymentEntry(input: SettlementInput): JournalEntry {
  const label = input.label ?? `Règlement fournisseur ${input.pieceRef}`;
  return finalize({
    journal: "TR",
    date: input.date,
    pieceRef: input.pieceRef,
    label,
    lines: [
      dr(ACCOUNTS.fournisseurs, label, input.amount, input.thirdPartyId),
      cr(input.treasuryAccount, label, input.amount),
    ],
  });
}

/**
 * Variation de stock de marchandises (inventaire intermittent) :
 * stock final > stock initial → D 311, C 6031 ; sinon l'inverse.
 */
export function stockVariationEntry(input: {
  date: string;
  pieceRef: string;
  openingValue: Xof;
  closingValue: Xof;
}): JournalEntry | null {
  const delta = input.closingValue - input.openingValue;
  if (delta === 0) return null;
  const label = `Variation de stock ${input.pieceRef}`;
  const lines =
    delta > 0
      ? [dr(ACCOUNTS.stockMarchandises, label, delta), cr(ACCOUNTS.variationStocksMarchandises, label, delta)]
      : [dr(ACCOUNTS.variationStocksMarchandises, label, -delta), cr(ACCOUNTS.stockMarchandises, label, -delta)];
  return finalize({ journal: "OD", date: input.date, pieceRef: input.pieceRef, label, lines });
}

/**
 * Centralisation mensuelle de la TVA : solde les 443x et 445x de la période
 * vers 4441 (TVA due) ou 4449 (crédit de TVA à reporter).
 */
export function vatSettlementEntry(input: {
  date: string;
  pieceRef: string;
  /** Soldes créditeurs des comptes 443x de la période, par compte. */
  collected: Record<string, Xof>;
  /** Soldes débiteurs des comptes 445x de la période, par compte. */
  deductible: Record<string, Xof>;
  /** Crédit de TVA reporté des mois précédents (solde débiteur du 4449), imputé sur la TVA due. */
  carriedCredit?: Xof;
}): JournalEntry | null {
  const label = `Centralisation TVA ${input.pieceRef}`;
  const lines: EntryLine[] = [];
  let collected = 0;
  let deductible = 0;
  for (const [account, amount] of Object.entries(input.collected)) {
    lines.push(dr(account, label, amount));
    collected += amount;
  }
  for (const [account, amount] of Object.entries(input.deductible)) {
    lines.push(cr(account, label, amount));
    deductible += amount;
  }
  const balance = collected - deductible;
  // Imputation du crédit reporté sur la TVA due du mois, dans la limite de celle-ci.
  const imputed = balance > 0 ? Math.min(balance, Math.max(0, input.carriedCredit ?? 0)) : 0;
  if (imputed > 0) lines.push(cr(ACCOUNTS.creditTva, `Imputation du crédit de TVA ${input.pieceRef}`, imputed));
  if (balance - imputed > 0) lines.push(cr(ACCOUNTS.tvaDue, label, balance - imputed));
  if (balance < 0) lines.push(dr(ACCOUNTS.creditTva, label, -balance));
  if (lines.every((l) => l.debit === 0 && l.credit === 0)) return null;
  return finalize({ journal: "OD", date: input.date, pieceRef: input.pieceRef, label, lines });
}
