import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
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

const leadTime = z.number().int().min(0).max(365);
const SupplierSchema = PartySchema.extend({ leadTimeDays: leadTime.optional() });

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
    return this.prisma.supplier.create({ data: { ...parse(SupplierSchema, body), companyId: t.companyId } });
  }

  /** Mise à jour d'un fournisseur (dont son délai de livraison, utilisé par les prévisions). */
  @Patch("suppliers/:id")
  async updateSupplier(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    const data = parse(SupplierSchema.partial(), body);
    const found = await this.prisma.supplier.findFirst({ where: { id, companyId: t.companyId } });
    if (!found) throw new NotFoundException("Fournisseur introuvable");
    return this.prisma.supplier.update({ where: { id }, data });
  }
}
