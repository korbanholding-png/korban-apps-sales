import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { purchaseEntry, roundXof, supplierPaymentEntry } from "@korban/domain";
import { AccountingService } from "../accounting/accounting.service.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { nextNumber } from "../common/sequences.ts";
import { assertSiteAccess, type TenantContext } from "../common/tenant.ts";
import { resolvePack, round3 } from "../products/packaging.ts";
import { StockService } from "../stock/stock.service.ts";

export interface PurchaseRequest {
  siteId: string;
  supplierId?: string;
  supplierRef?: string;
  freightHt?: number;
  customsDuties?: number;
  lines: Array<{ productId: string; quantity: number; unitCost?: number; unit?: string; vatRateBp?: number }>;
}

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly accounting: AccountingService,
  ) {}

  /** Bon de commande fournisseur. */
  order(t: TenantContext, req: PurchaseRequest) {
    assertSiteAccess(t, req.siteId);
    return this.prisma.$transaction(async (tx) => {
      if (req.supplierId && !(await tx.supplier.findFirst({ where: { id: req.supplierId, companyId: t.companyId } }))) {
        throw new NotFoundException("Fournisseur introuvable");
      }
      const products = await tx.product.findMany({
        where: { companyId: t.companyId, id: { in: req.lines.map((l) => l.productId) } },
        include: { units: true },
      });
      const byId = new Map(products.map((p) => [p.id, p]));
      // Quantité et coût dans le conditionnement acheté (ex. 2 cartons à 2 900 F).
      const lines = req.lines.map((l) => {
        const p = byId.get(l.productId);
        if (!p) throw new NotFoundException(`Produit ${l.productId} introuvable`);
        const pack = resolvePack(p, l.unit);
        return { ...l, unit: pack.unit, factor: pack.factor, unitCost: l.unitCost ?? pack.purchasePrice, vatRateBp: l.vatRateBp ?? p.vatRateBp };
      });
      const totalHt = lines.reduce((s, l) => s + roundXof(l.quantity * l.unitCost), 0);
      const totalVat = lines.reduce((s, l) => s + roundXof((roundXof(l.quantity * l.unitCost) * l.vatRateBp) / 10000), 0);
      const year = today().slice(0, 4);
      const number = `BC-${year}-${String(await nextNumber(tx, t.companyId, `PURCHASE-${year}`)).padStart(6, "0")}`;
      return tx.purchase.create({
        data: {
          companyId: t.companyId, siteId: req.siteId, supplierId: req.supplierId ?? null, supplierRef: req.supplierRef ?? null,
          number, status: "ORDERED", freightHt: BigInt(req.freightHt ?? 0), customsDuties: BigInt(req.customsDuties ?? 0),
          totalHt: BigInt(totalHt), totalVat: BigInt(totalVat), totalTtc: BigInt(totalHt + totalVat), createdById: t.userId,
          lines: { create: lines.map((l) => ({ productId: l.productId, quantityOrdered: l.quantity, unit: l.unit, factor: l.factor, unitCost: BigInt(l.unitCost), vatRateBp: l.vatRateBp })) },
        },
        include: { lines: true },
      });
    });
  }

  /**
   * Réception : entrée en stock au coût d'achat (prix + quote-part des frais de transport et de douane,
   * plus la TVA si l'entreprise ne la récupère pas), puis écriture d'achat D 601, 6015, 4452 / C 401, 4426.
   */
  receive(t: TenantContext, purchaseId: string, req: { date?: string; vatOnFreight?: number; lines: Array<{ lineId: string; quantity: number; lotNumber?: string; expiryDate?: string }> }) {
    const date = req.date ?? today();
    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findFirst({ where: { id: purchaseId, companyId: t.companyId }, include: { lines: true } });
      if (!purchase) throw new NotFoundException("Achat introuvable");
      assertSiteAccess(t, purchase.siteId);
      if (purchase.status === "RECEIVED" || purchase.status === "CANCELLED") throw new BadRequestException("Cet achat est déjà soldé");
      const company = await tx.company.findUniqueOrThrow({ where: { id: t.companyId } });
      const first = purchase.status === "ORDERED";
      const freight = first ? Number(purchase.freightHt) : 0;
      const duties = first ? Number(purchase.customsDuties) : 0;

      const received = req.lines.map((r) => {
        const line = purchase.lines.find((l) => l.id === r.lineId);
        if (!line) throw new NotFoundException(`Ligne ${r.lineId} absente de l'achat`);
        const remaining = Number(line.quantityOrdered) - Number(line.quantityReceived);
        if (r.quantity > remaining + 1e-9) throw new BadRequestException(`Quantité reçue supérieure au reste à recevoir (${remaining})`);
        const ht = roundXof(r.quantity * Number(line.unitCost));
        const vat = roundXof((ht * line.vatRateBp) / 10000);
        return { r, line, ht, vat };
      });
      const goodsHt = received.reduce((s, x) => s + x.ht, 0);
      const goodsVat = received.reduce((s, x) => s + x.vat, 0);
      if (goodsHt <= 0) throw new BadRequestException("Rien à réceptionner");
      const vatFreight = req.vatOnFreight ?? 0;
      const recoverable = company.vatSubject;

      for (const x of received) {
        // Quote-part des frais accessoires au prorata de la valeur, pour un coût d'entrée complet.
        const share = (x.ht / goodsHt) * (freight + duties + (recoverable ? 0 : vatFreight));
        const cost = x.ht + share + (recoverable ? 0 : x.vat);
        // Le stock entre en unités de base : 1 carton de 15 = 15 pièces, au coût exact du carton.
        await this.stock.apply(tx, t, {
          siteId: purchase.siteId, productId: x.line.productId, type: "RECEIPT", quantity: round3(x.r.quantity * Number(x.line.factor)),
          totalCost: cost, lotNumber: x.r.lotNumber, expiryDate: x.r.expiryDate,
          sourceType: "Purchase", sourceId: purchase.id,
        });
        await tx.purchaseLine.update({ where: { id: x.line.id }, data: { quantityReceived: { increment: x.r.quantity } } });
      }
      const after = await tx.purchaseLine.findMany({ where: { purchaseId: purchase.id } });
      const done = after.every((l) => Number(l.quantityReceived) >= Number(l.quantityOrdered) - 1e-9);
      await tx.purchase.update({ where: { id: purchase.id }, data: { status: done ? "RECEIVED" : "PARTIALLY_RECEIVED", receivedAt: new Date(`${date}T12:00:00Z`) } });

      const supplier = purchase.supplierId ? await tx.supplier.findUnique({ where: { id: purchase.supplierId } }) : null;
      await this.accounting.post(tx, t, purchaseEntry({
        date, pieceRef: purchase.supplierRef ?? purchase.number ?? purchase.id,
        supplierId: purchase.supplierId ?? undefined,
        goodsHt: recoverable ? goodsHt : goodsHt + goodsVat,
        freightHt: recoverable ? freight : freight + vatFreight,
        vatOnGoods: recoverable ? goodsVat : 0,
        vatOnFreight: recoverable ? vatFreight : 0,
        customsDuties: duties,
        label: `Achat ${purchase.number}${supplier ? ` ${supplier.name}` : ""}`,
      }), { type: "Purchase", id: purchase.id });

      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: { lines: true } });
    });
  }

  /** Liste des achats avec le montant déjà réglé au fournisseur. */
  async list(t: TenantContext, q: { status?: string }) {
    const rows = await this.prisma.purchase.findMany({
      where: {
        companyId: t.companyId,
        ...(t.siteIds ? { siteId: { in: t.siteIds } } : {}),
        ...(q.status ? { status: q.status as never } : {}),
      },
      include: { supplier: { select: { name: true } }, site: { select: { name: true } } },
      orderBy: { orderedAt: "desc" },
      take: 200,
    });
    const bal = await this.balances(t, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, payable: bal.get(r.id)?.due ?? 0, paidAmount: bal.get(r.id)?.paid ?? 0 }));
  }

  async get(t: TenantContext, id: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id, companyId: t.companyId },
      include: {
        supplier: true, site: { select: { name: true } },
        lines: { include: { product: { select: { name: true, sku: true, trackLots: true, baseUnit: true } } } },
      },
    });
    if (!purchase) throw new NotFoundException("Achat introuvable");
    assertSiteAccess(t, purchase.siteId);
    const bal = (await this.balances(t, [id])).get(id);
    return { ...purchase, payable: bal?.due ?? 0, paidAmount: bal?.paid ?? 0 };
  }

  /**
   * Dette et règlements de chaque achat, lus dans la comptabilité :
   * crédits du 401 des réceptions (dû) et débits du 401 des règlements (payé).
   */
  private async balances(t: TenantContext, ids: string[]) {
    const map = new Map<string, { due: number; paid: number }>();
    if (!ids.length) return map;
    const lines = await this.prisma.journalLine.findMany({
      where: {
        accountCode: { startsWith: "401" },
        entry: { companyId: t.companyId, sourceType: { in: ["Purchase", "PurchasePayment"] }, sourceId: { in: ids } },
      },
      select: { debit: true, credit: true, entry: { select: { sourceId: true } } },
    });
    for (const l of lines) {
      const cur = map.get(l.entry.sourceId!) ?? { due: 0, paid: 0 };
      cur.due += Number(l.credit);
      cur.paid += Number(l.debit);
      map.set(l.entry.sourceId!, cur);
    }
    return map;
  }

  /** Règlement fournisseur : D 401 / C trésorerie. */
  pay(t: TenantContext, purchaseId: string, req: { treasuryAccountId: string; amount: number; date?: string; reference?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findFirst({ where: { id: purchaseId, companyId: t.companyId } });
      if (!purchase) throw new NotFoundException("Achat introuvable");
      if (purchase.status === "ORDERED" || purchase.status === "CANCELLED") {
        throw new BadRequestException("Réglez un achat après sa réception");
      }
      const bal = (await this.balances(t, [purchase.id])).get(purchase.id) ?? { due: 0, paid: 0 };
      const due = bal.due - bal.paid;
      if (req.amount > due) throw new BadRequestException(`Montant supérieur au reste à payer (${due} F)`);
      const account = await tx.treasuryAccount.findFirst({ where: { id: req.treasuryAccountId, companyId: t.companyId } });
      if (!account) throw new NotFoundException("Compte de trésorerie introuvable");
      return this.accounting.post(tx, t, supplierPaymentEntry({
        date: req.date ?? today(), pieceRef: req.reference ?? purchase.number ?? purchase.id, amount: req.amount,
        treasuryAccount: account.accountCode, thirdPartyId: purchase.supplierId ?? undefined,
        label: `Règlement ${purchase.number}`,
      }), { type: "PurchasePayment", id: purchase.id });
    });
  }
}
