import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { assertSiteAccess, type TenantContext } from "../common/tenant.ts";

const isoDate = (v: string | undefined, name: string) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BadRequestException(`Paramètre ${name} attendu au format AAAA-MM-JJ`);
  return v;
};

/** Mouvements comptés comme entrées ou sorties ; les transferts internes restent visibles à part. */
const ENTRY_LABEL: Record<string, string> = {
  OPENING: "Stock initial", RECEIPT: "Achat", CUSTOMER_RETURN: "Retour client", TRANSFER_IN: "Transfert reçu", ADJUSTMENT: "Inventaire",
};
const EXIT_LABEL: Record<string, string> = {
  SALE: "Vente", LOSS: "Perte", INTERNAL_USE: "Usage interne", SUPPLIER_RETURN: "Retour fournisseur", TRANSFER_OUT: "Transfert envoyé", ADJUSTMENT: "Inventaire",
};

@Injectable()
export class StockReportService {
  constructor(private readonly prisma: PrismaService) {}

  private siteScope(t: TenantContext, siteId?: string) {
    if (siteId) {
      assertSiteAccess(t, siteId);
      return [siteId];
    }
    return t.siteIds;
  }

  /**
   * État du stock sur une période, article par article (valeurs au coût CMUP) :
   * stock initial + entrées − sorties = stock final ; valeur d'achat et valeur de vente du stock final ;
   * chiffre d'affaires HT réalisé sur la période.
   */
  async summary(t: TenantContext, q: { from?: string; to?: string; siteId?: string }) {
    const from = isoDate(q.from, "from");
    const to = isoDate(q.to, "to");
    const sites = this.siteScope(t, q.siteId);
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59.999Z`);
    const siteMv = sites ? Prisma.sql`AND m."siteId" = ANY(${sites}::text[])` : Prisma.empty;
    const siteSale = sites ? Prisma.sql`AND s."siteId" = ANY(${sites}::text[])` : Prisma.empty;
    // Pour toute l'entreprise, un transfert entre deux sites n'est ni une entrée ni une sortie.
    const flow = sites ? Prisma.empty : Prisma.sql`AND m.type NOT IN ('TRANSFER_IN', 'TRANSFER_OUT')`;

    const rows = await this.prisma.$queryRaw<Array<{
      id: string; sku: string; name: string; baseUnit: string; salePrice: bigint; purchasePrice: bigint; vatRateBp: number;
      init_q: string; init_v: bigint; in_q: string; in_v: bigint; out_q: string; out_v: bigint; revenue: bigint;
    }>>`
      SELECT p.id, p.sku, p.name, p."baseUnit", p."salePrice", p."purchasePrice", p."vatRateBp",
        COALESCE(mv.init_q, 0)::text AS init_q, COALESCE(mv.init_v, 0)::bigint AS init_v,
        COALESCE(mv.in_q, 0)::text AS in_q, COALESCE(mv.in_v, 0)::bigint AS in_v,
        COALESCE(mv.out_q, 0)::text AS out_q, COALESCE(mv.out_v, 0)::bigint AS out_v,
        COALESCE(sl.revenue, 0)::bigint AS revenue
      FROM "Product" p
      LEFT JOIN (
        SELECT m."productId",
          SUM(m.quantity) FILTER (WHERE m."occurredAt" < ${start}) AS init_q,
          SUM(m."totalCost") FILTER (WHERE m."occurredAt" < ${start}) AS init_v,
          SUM(m.quantity) FILTER (WHERE m."occurredAt" >= ${start} AND m.quantity > 0 ${flow}) AS in_q,
          SUM(m."totalCost") FILTER (WHERE m."occurredAt" >= ${start} AND m.quantity > 0 ${flow}) AS in_v,
          -SUM(m.quantity) FILTER (WHERE m."occurredAt" >= ${start} AND m.quantity < 0 ${flow}) AS out_q,
          -SUM(m."totalCost") FILTER (WHERE m."occurredAt" >= ${start} AND m.quantity < 0 ${flow}) AS out_v
        FROM "StockMovement" m
        WHERE m."companyId" = ${t.companyId} AND m."occurredAt" <= ${end} ${siteMv}
        GROUP BY m."productId"
      ) mv ON mv."productId" = p.id
      LEFT JOIN (
        SELECT l."productId",
          -- Montant de ligne ramené hors taxe quand le document est saisi TTC.
          SUM(
            (CASE WHEN s."pricesIncludeVat" THEN ROUND(l.amount * 10000.0 / (10000 + l."vatRateBp")) ELSE l.amount END)
            * (CASE WHEN s."docType" = 'CREDIT_NOTE' THEN -1 ELSE 1 END)
          ) AS revenue
        FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId"
        WHERE s."companyId" = ${t.companyId} AND s.status = 'VALIDATED'
          AND s."issuedAt" BETWEEN ${start} AND ${end} ${siteSale}
        GROUP BY l."productId"
      ) sl ON sl."productId" = p.id
      WHERE p."companyId" = ${t.companyId} AND p."trackStock" = true
      ORDER BY p.name`;

    const products = rows.map((r) => {
      const initial = { quantity: Number(r.init_q), value: Number(r.init_v) };
      const entries = { quantity: Number(r.in_q), value: Number(r.in_v) };
      const exits = { quantity: Number(r.out_q), value: Number(r.out_v) };
      const finalQty = Math.round((initial.quantity + entries.quantity - exits.quantity) * 1000) / 1000;
      const finalValue = initial.value + entries.value - exits.value;
      return {
        productId: r.id, sku: r.sku, name: r.name, unit: r.baseUnit,
        initial, entries, exits,
        final: {
          quantity: finalQty,
          /** Valeur d'achat du stock (coût moyen pondéré). */
          value: finalValue,
          averageCost: finalQty > 0 ? Math.round(finalValue / finalQty) : 0,
          /** Valeur de vente du stock au prix de vente TTC actuel. */
          saleValue: Math.round(Math.max(0, finalQty) * Number(r.salePrice)),
        },
        purchasePrice: Number(r.purchasePrice),
        salePrice: Number(r.salePrice),
        /** Chiffre d'affaires HT réalisé sur la période. */
        revenueHt: Number(r.revenue),
      };
    });
    const sum = (f: (p: (typeof products)[number]) => number) => products.reduce((s, p) => s + f(p), 0);
    return {
      from, to, siteId: q.siteId ?? null, products,
      totals: {
        initialValue: sum((p) => p.initial.value),
        entriesValue: sum((p) => p.entries.value),
        exitsValue: sum((p) => p.exits.value),
        finalValue: sum((p) => p.final.value),
        finalSaleValue: sum((p) => p.final.saleValue),
        revenueHt: sum((p) => p.revenueHt),
      },
    };
  }

  /** Fiche de stock d'un article : chaque mouvement de la période, avec quantité et valeur cumulées. */
  async card(t: TenantContext, productId: string, q: { from?: string; to?: string; siteId?: string }) {
    const from = isoDate(q.from, "from");
    const to = isoDate(q.to, "to");
    const sites = this.siteScope(t, q.siteId);
    const product = await this.prisma.product.findFirst({ where: { id: productId, companyId: t.companyId } });
    if (!product) throw new NotFoundException("Produit introuvable");
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T23:59:59.999Z`);
    const where = { companyId: t.companyId, productId, ...(sites ? { siteId: { in: sites } } : {}) };
    const before = await this.prisma.stockMovement.aggregate({ where: { ...where, occurredAt: { lt: start } }, _sum: { quantity: true, totalCost: true } });
    const moves = await this.prisma.stockMovement.findMany({
      where: { ...where, occurredAt: { gte: start, lte: end } },
      include: { site: { select: { name: true } }, lot: { select: { lotNumber: true } } },
      orderBy: { occurredAt: "asc" },
    });
    let qty = Number(before._sum.quantity ?? 0);
    let value = Number(before._sum.totalCost ?? 0);
    const opening = { quantity: qty, value };
    const lines = moves.map((m) => {
      const q2 = Number(m.quantity);
      const v2 = Number(m.totalCost);
      qty = Math.round((qty + q2) * 1000) / 1000;
      value += v2;
      return {
        date: m.occurredAt.toISOString(),
        type: m.type,
        label: (q2 >= 0 ? ENTRY_LABEL : EXIT_LABEL)[m.type] ?? m.type,
        site: m.site.name,
        lot: m.lot?.lotNumber ?? null,
        reason: m.reason,
        sourceType: m.sourceType,
        sourceId: m.sourceId,
        entryQty: q2 > 0 ? q2 : 0,
        exitQty: q2 < 0 ? -q2 : 0,
        unitCost: Number(m.unitCost),
        value: v2,
        balanceQty: qty,
        balanceValue: value,
      };
    });
    return {
      product: { id: product.id, sku: product.sku, name: product.name, unit: product.baseUnit, salePrice: Number(product.salePrice) },
      from, to, opening, lines, closing: { quantity: qty, value },
    };
  }
}
