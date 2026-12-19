import { BadRequestException, Controller, Get, Query } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";

const isoDate = (v: string | undefined, name: string) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BadRequestException(`Paramètre ${name} attendu au format AAAA-MM-JJ`);
  return v;
};

/**
 * Tableau de bord de gestion : chiffre d'affaires HT, coût des ventes (CMUP), marge,
 * charges hors achats, bénéfice net de gestion et ventes par jour.
 * Les avoirs viennent en déduction des ventes.
 */
@Controller("reports")
export class ReportsController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles("OWNER", "SITE_MANAGER", "ACCOUNTANT")
  @Get("summary")
  async summary(@Tenant() t: TenantContext, @Query("from") fromQ?: string, @Query("to") toQ?: string, @Query("siteId") siteId?: string) {
    const from = isoDate(fromQ, "from");
    const to = isoDate(toQ, "to");
    if (siteId && t.siteIds && !t.siteIds.includes(siteId)) throw new BadRequestException("Site non autorisé");
    const siteFilter = siteId ? [siteId] : t.siteIds;
    const siteSql = siteFilter ? `AND s."siteId" = ANY($4::text[])` : "";
    const params: unknown[] = [t.companyId, `${from}T00:00:00Z`, `${to}T23:59:59Z`];
    if (siteFilter) params.push(siteFilter);

    const daily = await this.prisma.$queryRawUnsafe<Array<{ day: string; revenue: bigint; cost: bigint; count: bigint }>>(
      `SELECT to_char(s."issuedAt", 'YYYY-MM-DD') AS day,
              SUM(CASE WHEN s."docType" = 'CREDIT_NOTE' THEN -s."totalHt" ELSE s."totalHt" END)::bigint AS revenue,
              COALESCE(SUM((SELECT SUM(l."costAmount") FROM "SaleLine" l WHERE l."saleId" = s.id)
                 * CASE WHEN s."docType" = 'CREDIT_NOTE' THEN -1 ELSE 1 END), 0)::bigint AS cost,
              COUNT(*) FILTER (WHERE s."docType" <> 'CREDIT_NOTE')::bigint AS count
         FROM "Sale" s
        WHERE s."companyId" = $1 AND s.status = 'VALIDATED'
          AND s."issuedAt" BETWEEN $2::timestamptz AND $3::timestamptz ${siteSql}
        GROUP BY 1 ORDER BY 1`,
      ...params,
    );

    const expenseSite = siteFilter ? { siteId: { in: siteFilter } } : {};
    const expenses = await this.prisma.expense.groupBy({
      by: ["categoryId"],
      where: { companyId: t.companyId, spentOn: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) }, ...expenseSite },
      _sum: { amountHt: true },
    });
    const categories = await this.prisma.expenseCategory.findMany({
      where: { id: { in: expenses.map((e) => e.categoryId) } },
      select: { id: true, name: true },
    });
    const names = new Map(categories.map((c) => [c.id, c.name]));

    const revenue = daily.reduce((s, d) => s + Number(d.revenue), 0);
    const cost = daily.reduce((s, d) => s + Number(d.cost), 0);
    const charges = expenses.reduce((s, e) => s + Number(e._sum.amountHt ?? 0), 0);
    return {
      period: { from, to },
      revenueHt: revenue,
      costOfSales: cost,
      grossMargin: revenue - cost,
      marginRate: revenue ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : 0,
      charges,
      netProfit: revenue - cost - charges,
      salesCount: daily.reduce((s, d) => s + Number(d.count), 0),
      chargesByCategory: expenses.map((e) => ({ category: names.get(e.categoryId) ?? "?", amount: Number(e._sum.amountHt ?? 0) })),
      daily: daily.map((d) => ({ day: d.day, revenueHt: Number(d.revenue), margin: Number(d.revenue) - Number(d.cost) })),
    };
  }
}
