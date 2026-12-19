import { Body, Controller, Get, Post } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";
import { assertLimit } from "../subscription/limits.ts";

const SiteSchema = z.object({
  name: z.string().min(2),
  type: z.enum(["STORE", "WAREHOUSE", "PHARMACY", "KITCHEN", "OTHER"]).default("STORE"),
  address: z.string().optional(),
});

@Controller("sites")
export class SitesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Tenant() t: TenantContext) {
    return this.prisma.site.findMany({
      where: { companyId: t.companyId, active: true, ...(t.siteIds ? { id: { in: t.siteIds } } : {}) },
      orderBy: { name: "asc" },
    });
  }

  @Roles("OWNER")
  @Post()
  async create(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(SiteSchema, body);
    await assertLimit(this.prisma, t, "sites");
    return this.prisma.site.create({ data: { ...input, companyId: t.companyId } });
  }
}
