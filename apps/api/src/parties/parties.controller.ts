import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Tenant, type TenantContext } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";

const PartySchema = z.object({
  name: z.string().min(2),
  phone: z.string().optional(),
  email: z.email().optional(),
  address: z.string().optional(),
  taxId: z.string().optional(),
});

const search = (q?: string) => (q ? { name: { contains: q, mode: "insensitive" as const } } : {});

@Controller()
export class PartiesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("customers")
  customers(@Tenant() t: TenantContext, @Query("q") q?: string) {
    return this.prisma.customer.findMany({ where: { companyId: t.companyId, ...search(q) }, orderBy: { name: "asc" }, take: 100 });
  }

  @Post("customers")
  createCustomer(@Tenant() t: TenantContext, @Body() body: unknown) {
    return this.prisma.customer.create({ data: { ...parse(PartySchema, body), companyId: t.companyId } });
  }

  @Get("suppliers")
  suppliers(@Tenant() t: TenantContext, @Query("q") q?: string) {
    return this.prisma.supplier.findMany({ where: { companyId: t.companyId, ...search(q) }, orderBy: { name: "asc" }, take: 100 });
  }

  @Post("suppliers")
  createSupplier(@Tenant() t: TenantContext, @Body() body: unknown) {
    return this.prisma.supplier.create({ data: { ...parse(PartySchema, body), companyId: t.companyId } });
  }
}
