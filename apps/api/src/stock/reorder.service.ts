import { Injectable } from "@nestjs/common";
import { forecastReorder, type ForecastStatus } from "@korban/domain";
import { Prisma } from "../generated/prisma/client.ts";
import { PrismaService } from "../common/prisma.service.ts";
import type { TenantContext } from "../common/tenant.ts";

export interface ReorderOptions {
  siteId?: string;
  /** Jours d'historique de ventes analysés. */
  windowDays: number;
  /** Jours de ventes à couvrir après livraison. */
  coverDays: number;
  safetyDays: number;
}

const PRIORITY: Record<ForecastStatus, number> = { STOCKOUT: 0, ORDER: 1, WATCH: 2, OK: 3, DORMANT: 4, NO_DATA: 5 };

/** Prévisions de réapprovisionnement par article, à partir des ventes, du stock et des commandes en cours. */
@Injectable()
export class ReorderService {
  constructor(private readonly prisma: PrismaService) {}

  async suggestions(t: TenantContext, o: ReorderOptions) {
    const siteSql = o.siteId ? Prisma.sql`AND m."siteId" = ${o.siteId}` : Prisma.empty;
    // Fenêtre de N jours, aujourd'hui compris.
    const since = new Date(Date.now() - (o.windowDays - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);

    const [products, levels, sales, onOrder, lastPurchase] = await Promise.all([
      this.prisma.product.findMany({
        where: { companyId: t.companyId, active: true, trackStock: true, saleKind: { not: "SERVICES" } },
        include: { units: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.stockLevel.groupBy({
        by: ["productId"],
        where: { product: { companyId: t.companyId }, ...(o.siteId ? { siteId: o.siteId } : {}) },
        _sum: { quantity: true },
      }),
      this.prisma.$queryRaw<Array<{ productId: string; day: Date; qty: number }>>`
        SELECT m."productId", date_trunc('day', m."occurredAt") AS day, SUM(-m.quantity)::float8 AS qty
        FROM "StockMovement" m
        WHERE m."companyId" = ${t.companyId} AND m.type = 'SALE' AND m."occurredAt" >= ${since} ${siteSql}
        GROUP BY 1, 2`,
      this.prisma.$queryRaw<Array<{ productId: string; qty: number }>>`
        SELECT l."productId", SUM((l."quantityOrdered" - l."quantityReceived") * l.factor)::float8 AS qty
        FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId"
        WHERE p."companyId" = ${t.companyId} AND p.status IN ('ORDERED', 'PARTIALLY_RECEIVED')
          ${o.siteId ? Prisma.sql`AND p."siteId" = ${o.siteId}` : Prisma.empty}
        GROUP BY 1`,
      // Dernier achat de chaque article : fournisseur habituel, conditionnement et prix.
      this.prisma.$queryRaw<Array<{ productId: string; supplierId: string | null; supplierName: string | null; leadTimeDays: number | null; unit: string; factor: number; unitCost: bigint }>>`
        SELECT DISTINCT ON (l."productId") l."productId", p."supplierId", s.name AS "supplierName", s."leadTimeDays",
          l.unit, l.factor::float8 AS factor, l."unitCost"
        FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId" LEFT JOIN "Supplier" s ON s.id = p."supplierId"
        WHERE p."companyId" = ${t.companyId} AND p.status <> 'CANCELLED'
        ORDER BY l."productId", p."orderedAt" DESC`,
    ]);

    const stock = new Map(levels.map((l) => [l.productId, Number(l._sum.quantity ?? 0)]));
    const ordered = new Map(onOrder.map((r) => [r.productId, Number(r.qty)]));
    const last = new Map(lastPurchase.map((r) => [r.productId, r]));
    const byProduct = new Map<string, Map<string, number>>();
    for (const s of sales) {
      const m = byProduct.get(s.productId) ?? new Map<string, number>();
      m.set(s.day.toISOString().slice(0, 10), Number(s.qty));
      byProduct.set(s.productId, m);
    }
    const days: string[] = [];
    for (let i = 0; i < o.windowDays; i++) days.push(new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10));

    const rows = products.map((p) => {
      const lp = last.get(p.id);
      // Conditionnement d'achat : celui du dernier achat, sinon le plus grand conditionnement du produit.
      const biggest = [...p.units].sort((a, b) => Number(b.factor) - Number(a.factor))[0];
      const pack = lp && lp.factor !== 1
        ? { unit: lp.unit, factor: lp.factor, cost: Number(lp.unitCost) }
        : !lp && biggest
          ? { unit: biggest.unit, factor: Number(biggest.factor), cost: biggest.purchasePrice != null ? Number(biggest.purchasePrice) : Math.round(Number(p.purchasePrice) * Number(biggest.factor)) }
          : { unit: p.baseUnit, factor: 1, cost: lp ? Number(lp.unitCost) : Number(p.purchasePrice) };
      const leadTimeDays = lp?.leadTimeDays ?? 7;
      const history = byProduct.get(p.id);
      const f = forecastReorder({
        dailySales: days.map((d) => history?.get(d) ?? 0),
        onHand: stock.get(p.id) ?? 0,
        onOrder: ordered.get(p.id) ?? 0,
        leadTimeDays, coverDays: o.coverDays, safetyDays: o.safetyDays, packFactor: pack.factor,
      });
      // Seuil d'alerte saisi sur la fiche : il déclenche aussi une commande.
      const threshold = Number(p.reorderThreshold);
      const onHand = stock.get(p.id) ?? 0;
      const status: ForecastStatus = f.status !== "STOCKOUT" && threshold > 0 && onHand + (ordered.get(p.id) ?? 0) <= threshold && f.status !== "ORDER" ? "ORDER" : f.status;
      const suggestedPacks = status === "ORDER" && f.suggestedPacks === 0 ? 1 : f.suggestedPacks;
      return {
        productId: p.id, sku: p.sku, name: p.name, baseUnit: p.baseUnit,
        onHand, onOrder: ordered.get(p.id) ?? 0,
        soldInWindow: history ? [...history.values()].reduce((s, q) => s + q, 0) : 0,
        ...f, status,
        suggestedPacks, suggested: Math.round(suggestedPacks * pack.factor * 1000) / 1000,
        stockoutDate: f.daysLeft === null ? null : new Date(Date.now() + f.daysLeft * 86_400_000).toISOString().slice(0, 10),
        supplierId: lp?.supplierId ?? null, supplierName: lp?.supplierName ?? null, leadTimeDays,
        pack, estimatedCost: suggestedPacks * pack.cost,
      };
    });
    rows.sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status] || (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.name.localeCompare(b.name, "fr"));
    return {
      windowDays: o.windowDays, coverDays: o.coverDays, safetyDays: o.safetyDays,
      rows,
      totals: {
        toOrder: rows.filter((r) => r.suggestedPacks > 0).length,
        stockouts: rows.filter((r) => r.status === "STOCKOUT").length,
        estimatedCost: rows.reduce((s, r) => s + r.estimatedCost, 0),
      },
    };
  }
}
