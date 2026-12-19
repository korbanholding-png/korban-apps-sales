import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  ACCOUNTS,
  computeDocumentTotals,
  customerReceiptEntry,
  roundXof,
  saleEntry,
  saleReturnEntry,
  type DocumentLineInput,
  type SaleKind as DomainSaleKind,
} from "@korban/domain";
import type { Prisma, SaleKind } from "../generated/prisma/client.ts";
import { AccountingService } from "../accounting/accounting.service.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { nextNumber } from "../common/sequences.ts";
import { assertSiteAccess, type TenantContext } from "../common/tenant.ts";
import { resolvePack, round3 } from "../products/packaging.ts";
import { StockService } from "../stock/stock.service.ts";

type Tx = Prisma.TransactionClient;

export interface SaleRequest {
  siteId: string;
  docType: "TICKET" | "INVOICE";
  customerId?: string;
  date?: string;
  pricesIncludeVat: boolean;
  lines: Array<{ productId: string; quantity: number; unit?: string; unitPrice?: number; discount?: number; lotNumber?: string }>;
  payments: Array<{ treasuryAccountId: string; method: "CASH" | "MOBILE_MONEY" | "CARD" | "BANK_TRANSFER" | "CHEQUE"; amount: number; reference?: string }>;
  cashSessionId?: string;
  /** Identifiant posé par l'appareil ; une vente déjà reçue avec ce numéro est renvoyée telle quelle. */
  clientRef?: string;
}

const KIND: Record<SaleKind, DomainSaleKind> = {
  GOODS: "marchandises",
  FINISHED_GOODS: "produitsFinis",
  SERVICES: "services",
};
const PREFIX = { TICKET: "TK", INVOICE: "FA", CREDIT_NOTE: "AV" } as const;
const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly accounting: AccountingService,
  ) {}

  /**
   * Valide une vente en une seule transaction : numéro continu, sortie de stock (FEFO pour les lots),
   * écritures de vente puis d'encaissement. Si une étape échoue, rien n'est enregistré.
   */
  create(t: TenantContext, req: SaleRequest) {
    assertSiteAccess(t, req.siteId);
    if (req.docType === "INVOICE" && !req.customerId) throw new BadRequestException("Une facture doit désigner un client");
    const date = req.date ?? today();

    return this.prisma.$transaction(async (tx) => {
      if (req.clientRef) {
        // Caisse hors-ligne : un renvoi après coupure réseau ne doit pas enregistrer la vente deux fois.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${t.companyId}:${req.clientRef}`}))`;
        const existing = await tx.sale.findFirst({
          where: { companyId: t.companyId, clientRef: req.clientRef },
          include: { lines: true, payments: true },
        });
        if (existing) return existing;
      }
      const company = await tx.company.findUniqueOrThrow({ where: { id: t.companyId } });
      if (req.customerId && !(await tx.customer.findFirst({ where: { id: req.customerId, companyId: t.companyId } }))) {
        throw new NotFoundException("Client introuvable");
      }
      const products = await tx.product.findMany({
        where: { companyId: t.companyId, id: { in: req.lines.map((l) => l.productId) } },
        include: { units: true },
      });
      const byId = new Map(products.map((p) => [p.id, p]));

      // Lignes de document, au prix du produit converti dans la base du document (HT ou TTC).
      const docLines = req.lines.map((l) => {
        const p = byId.get(l.productId);
        if (!p) throw new NotFoundException(`Produit ${l.productId} introuvable`);
        const vatRate = company.vatSubject ? p.vatRateBp : 0;
        // Prix du conditionnement vendu (pièce, carton, kg…) ; le stock sort en unités de base.
        const pack = resolvePack(p, l.unit);
        let unitPrice = l.unitPrice ?? pack.salePrice;
        if (l.unitPrice === undefined && p.pricesIncludeVat !== req.pricesIncludeVat) {
          unitPrice = p.pricesIncludeVat
            ? roundXof((unitPrice * 10000) / (10000 + p.vatRateBp))
            : roundXof((unitPrice * (10000 + vatRate)) / 10000);
        }
        return { req: l, product: p, pack, baseQty: round3(l.quantity * pack.factor), input: { label: p.name, quantity: l.quantity, unitPrice, vatRate, discount: l.discount ?? 0 } as DocumentLineInput };
      });

      // Totaux par nature de vente (701 / 702 / 706), puis totaux du document.
      const groups = new Map<SaleKind, typeof docLines>();
      for (const d of docLines) groups.set(d.product.saleKind, [...(groups.get(d.product.saleKind) ?? []), d]);
      const groupTotals = [...groups.entries()].map(([kind, ls]) => ({
        kind, totals: computeDocumentTotals(ls.map((x) => x.input), req.pricesIncludeVat),
      }));
      const totalHt = groupTotals.reduce((s, g) => s + g.totals.totalHt, 0);
      const totalVat = groupTotals.reduce((s, g) => s + g.totals.totalVat, 0);
      const totalTtc = totalHt + totalVat;

      const paid = req.payments.reduce((s, p) => s + p.amount, 0);
      if (paid > totalTtc) throw new BadRequestException(`Paiements (${paid} F) supérieurs au total (${totalTtc} F)`);
      if (!req.customerId && paid !== totalTtc) {
        throw new BadRequestException("Une vente sans client doit être payée en totalité");
      }
      const treasury = await tx.treasuryAccount.findMany({
        where: { companyId: t.companyId, id: { in: req.payments.map((p) => p.treasuryAccountId) } },
      });
      const treasuryById = new Map(treasury.map((a) => [a.id, a]));
      for (const p of req.payments) {
        if (!treasuryById.has(p.treasuryAccountId)) throw new NotFoundException("Compte de trésorerie introuvable");
      }

      const year = date.slice(0, 4);
      const seq = await nextNumber(tx, t.companyId, `${req.docType}-${year}`);
      const number = `${PREFIX[req.docType]}-${year}-${String(seq).padStart(6, "0")}`;

      const sale = await tx.sale.create({
        data: {
          companyId: t.companyId,
          siteId: req.siteId,
          cashSessionId: req.cashSessionId ?? null,
          customerId: req.customerId ?? null,
          docType: req.docType,
          clientRef: req.clientRef ?? null,
          number,
          status: "VALIDATED",
          pricesIncludeVat: req.pricesIncludeVat,
          totalHt: BigInt(totalHt),
          totalVat: BigInt(totalVat),
          totalTtc: BigInt(totalTtc),
          // Les factures passent par la plateforme FNE de la DGI ; la certification est faite ensuite.
          fneStatus: req.docType === "INVOICE" ? "PENDING" : "NOT_REQUIRED",
          issuedAt: new Date(`${date}T12:00:00Z`),
          createdById: t.userId,
        },
      });

      // Sortie de stock ligne par ligne, lots choisis par date de péremption (FEFO).
      let totalCost = 0;
      for (const d of docLines) {
        const lineAmount = roundXof(d.input.quantity * d.input.unitPrice) - (d.input.discount ?? 0);
        const allocations = d.product.trackStock && d.product.saleKind !== "SERVICES"
          ? await this.allocate(tx, d.product.id, req.siteId, d.baseQty, d.req.lotNumber, d.product.trackLots)
          : [{ lotNumber: undefined as string | undefined, quantity: d.baseQty, lotId: null as string | null }];
        let lineCost = 0;
        for (const a of allocations) {
          if (d.product.trackStock && d.product.saleKind !== "SERVICES") {
            const mv = await this.stock.apply(tx, t, {
              siteId: req.siteId, productId: d.product.id, type: "SALE", quantity: -a.quantity,
              lotNumber: a.lotNumber, sourceType: "Sale", sourceId: sale.id,
            });
            lineCost += -Number(mv.totalCost);
          }
        }
        totalCost += lineCost;
        await tx.saleLine.create({
          data: {
            saleId: sale.id,
            productId: d.product.id,
            lotId: allocations.length === 1 ? allocations[0]!.lotId : null,
            label: allocations.length > 1
              ? `${d.product.name}${packLabel(d.pack, d.product.baseUnit)} (lots ${allocations.map((a) => a.lotNumber).join(", ")})`
              : `${d.product.name}${packLabel(d.pack, d.product.baseUnit)}`,
            quantity: d.req.quantity,
            unit: d.pack.unit,
            factor: d.pack.factor,
            unitPrice: BigInt(d.input.unitPrice),
            discount: BigInt(d.input.discount ?? 0),
            vatRateBp: d.input.vatRate,
            amount: BigInt(lineAmount),
            costAmount: BigInt(lineCost),
          },
        });
      }

      for (const p of req.payments) {
        await tx.payment.create({
          data: { saleId: sale.id, treasuryAccountId: p.treasuryAccountId, method: p.method, amount: BigInt(p.amount), reference: p.reference ?? null },
        });
      }

      // Écritures : vente (D 411 / C 70x, 443x) par nature, puis encaissements (D trésorerie / C 411).
      const source = { type: "Sale", id: sale.id };
      for (const g of groupTotals) {
        await this.accounting.post(tx, t, saleEntry({
          date, pieceRef: number, kind: KIND[g.kind], vatByRate: g.totals.vatByRate,
          debitAccount: ACCOUNTS.clients, customerId: req.customerId, label: `${req.docType === "INVOICE" ? "Facture" : "Ticket"} ${number}`,
        }), source);
      }
      for (const p of req.payments) {
        await this.accounting.post(tx, t, customerReceiptEntry({
          date, pieceRef: number, amount: p.amount, treasuryAccount: treasuryById.get(p.treasuryAccountId)!.accountCode,
          thirdPartyId: req.customerId, label: `Encaissement ${number}`,
        }), source);
      }
      if (company.inventoryMethod === "PERMANENT" && totalCost > 0) {
        await this.accounting.post(tx, t, {
          journal: "OD", date, pieceRef: number, label: `Sortie de stock ${number}`,
          lines: [
            { account: ACCOUNTS.variationStocksMarchandises, label: `Sortie de stock ${number}`, debit: totalCost, credit: 0 },
            { account: ACCOUNTS.stockMarchandises, label: `Sortie de stock ${number}`, debit: 0, credit: totalCost },
          ],
        }, source);
      }

      return tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: { lines: true, payments: true } });
    });
  }

  /** Répartit une quantité sur les lots disponibles, le plus proche de la péremption d'abord. */
  private async allocate(tx: Tx, productId: string, siteId: string, quantity: number, lotNumber: string | undefined, trackLots: boolean) {
    if (!trackLots) return [{ lotNumber: undefined, quantity, lotId: null }];
    if (lotNumber) {
      const lot = await tx.lot.findUnique({ where: { productId_lotNumber: { productId, lotNumber } } });
      return [{ lotNumber, quantity, lotId: lot?.id ?? null }];
    }
    const levels = await tx.stockLevel.findMany({
      where: { productId, siteId, quantity: { gt: 0 }, lotId: { not: null } },
      include: { lot: true },
      orderBy: [{ lot: { expiryDate: { sort: "asc", nulls: "last" } } }],
    });
    const result: Array<{ lotNumber: string | undefined; quantity: number; lotId: string | null }> = [];
    let rest = quantity;
    for (const l of levels) {
      if (rest <= 0) break;
      if (l.lot!.expiryDate && l.lot!.expiryDate < new Date(new Date().toISOString().slice(0, 10))) continue; // jamais un lot périmé
      const take = Math.min(rest, Number(l.quantity));
      result.push({ lotNumber: l.lot!.lotNumber, quantity: take, lotId: l.lotId });
      rest -= take;
    }
    if (rest > 1e-9) throw new BadRequestException(`Stock non périmé insuffisant : il manque ${rest}`);
    return result;
  }

  /**
   * Avoir total sur une vente validée : retour en stock au coût d'origine et contrepassation
   * de l'écriture de vente. Le montant reste dû au client (crédit au 411) jusqu'au remboursement.
   */
  creditNote(t: TenantContext, saleId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id: saleId, companyId: t.companyId },
        include: { lines: true, derived: true },
      });
      if (!sale) throw new NotFoundException("Vente introuvable");
      assertSiteAccess(t, sale.siteId);
      if (sale.docType === "CREDIT_NOTE" || sale.status !== "VALIDATED") throw new BadRequestException("Cette pièce ne peut pas recevoir d'avoir");
      if (sale.derived.some((d) => d.docType === "CREDIT_NOTE")) throw new BadRequestException("Un avoir existe déjà pour cette vente");

      const date = today();
      const year = date.slice(0, 4);
      const number = `AV-${year}-${String(await nextNumber(tx, t.companyId, `CREDIT_NOTE-${year}`)).padStart(6, "0")}`;
      const credit = await tx.sale.create({
        data: {
          companyId: t.companyId, siteId: sale.siteId, customerId: sale.customerId, docType: "CREDIT_NOTE",
          number, status: "VALIDATED", pricesIncludeVat: sale.pricesIncludeVat, originId: sale.id,
          totalHt: sale.totalHt, totalVat: sale.totalVat, totalTtc: sale.totalTtc,
          fneStatus: sale.fneStatus === "NOT_REQUIRED" ? "NOT_REQUIRED" : "PENDING",
          issuedAt: new Date(), createdById: t.userId,
        },
      });
      for (const l of sale.lines) {
        await tx.saleLine.create({
          data: {
            saleId: credit.id, productId: l.productId, lotId: l.lotId, label: `${l.label} (avoir)`, quantity: l.quantity, unit: l.unit, factor: l.factor,
            unitPrice: l.unitPrice, discount: l.discount, vatRateBp: l.vatRateBp, amount: l.amount, costAmount: l.costAmount,
          },
        });
      }
      // Retour en stock : chaque sortie d'origine est inversée, au même lot et au même coût.
      const outs = await tx.stockMovement.findMany({
        where: { companyId: t.companyId, sourceType: "Sale", sourceId: sale.id, type: "SALE" },
        include: { lot: true },
      });
      for (const m of outs) {
        const q = -Number(m.quantity);
        await this.stock.apply(tx, t, {
          siteId: m.siteId, productId: m.productId, type: "CUSTOMER_RETURN", quantity: q,
          totalCost: -Number(m.totalCost), lotNumber: m.lot?.lotNumber, reason,
          sourceType: "Sale", sourceId: credit.id,
        });
      }
      // Contrepassation de chaque écriture de vente d'origine (journal VT).
      const original = await tx.journalEntry.findMany({
        where: { companyId: t.companyId, sourceType: "Sale", sourceId: sale.id, journal: "VT" },
        include: { lines: true },
      });
      for (const e of original) {
        const revenue = e.lines.find((l) => l.accountCode.startsWith("70"));
        const kind: DomainSaleKind = revenue?.accountCode === "706" ? "services" : revenue?.accountCode === "702" ? "produitsFinis" : "marchandises";
        const vat = e.lines.filter((l) => l.accountCode.startsWith("443")).reduce((s, l) => s + Number(l.credit), 0);
        const ht = e.lines.filter((l) => l.accountCode.startsWith("70")).reduce((s, l) => s + Number(l.credit), 0);
        await this.accounting.post(tx, t, saleReturnEntry({
          date, pieceRef: number, kind, vatByRate: [{ rate: 0, baseHt: ht, vat }],
          debitAccount: ACCOUNTS.clients, customerId: sale.customerId ?? undefined, label: `Avoir ${number} sur ${sale.number}`,
        }), { type: "Sale", id: credit.id });
      }
      // Inventaire permanent : la sortie de stock d'origine (D 6031 / C 311) est inversée.
      const stockEntries = await tx.journalEntry.findMany({
        where: { companyId: t.companyId, sourceType: "Sale", sourceId: sale.id, journal: "OD" },
        include: { lines: true },
      });
      for (const e of stockEntries) {
        await this.accounting.post(tx, t, {
          journal: "OD", date, pieceRef: number, label: `Retour en stock ${number}`,
          lines: e.lines.map((l) => ({ account: l.accountCode, label: `Retour en stock ${number}`, debit: Number(l.credit), credit: Number(l.debit) })),
        }, { type: "Sale", id: credit.id });
      }
      await tx.auditLog.create({
        data: { companyId: t.companyId, userId: t.userId, action: "CREDIT_NOTE", entity: "Sale", entityId: sale.id, details: { creditNote: number, reason } },
      });
      return tx.sale.findUniqueOrThrow({ where: { id: credit.id }, include: { lines: true } });
    });
  }

  async get(t: TenantContext, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, companyId: t.companyId },
      include: { lines: true, payments: true, customer: true, site: true, company: true },
    });
    if (!sale) throw new NotFoundException("Vente introuvable");
    assertSiteAccess(t, sale.siteId);
    return sale;
  }

  list(t: TenantContext, q: { siteId?: string; from?: string; to?: string; docType?: "TICKET" | "INVOICE" | "CREDIT_NOTE" }) {
    if (q.siteId) assertSiteAccess(t, q.siteId);
    return this.prisma.sale.findMany({
      where: {
        companyId: t.companyId,
        ...(q.siteId ? { siteId: q.siteId } : t.siteIds ? { siteId: { in: t.siteIds } } : {}),
        ...(q.docType ? { docType: q.docType } : {}),
        issuedAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59Z`) } : {}) },
      },
      include: { customer: { select: { name: true } } },
      orderBy: { issuedAt: "desc" },
      take: 200,
    });
  }
}

/** « (carton de 15) » pour une ligne vendue par conditionnement. */
function packLabel(pack: { unit: string; factor: number }, _baseUnit: string) {
  return pack.factor === 1 ? "" : ` (${pack.unit} de ${pack.factor})`;
}
