import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";
import { SalesService } from "./sales.service.ts";

const SaleSchema = z.object({
  siteId: z.uuid(),
  docType: z.enum(["TICKET", "INVOICE"]),
  customerId: z.uuid().optional(),
  date: z.iso.date().optional(),
  pricesIncludeVat: z.boolean().default(true),
  cashSessionId: z.uuid().optional(),
  clientRef: z.string().min(8).max(64).optional(),
  lines: z.array(z.object({
    productId: z.uuid(),
    quantity: z.number().positive(),
    /** Conditionnement vendu (ex. « carton ») ; par défaut l'unité de base. */
    unit: z.string().min(1).optional(),
    unitPrice: z.number().int().nonnegative().optional(),
    discount: z.number().int().nonnegative().optional(),
    lotNumber: z.string().optional(),
  })).min(1, "Au moins une ligne"),
  payments: z.array(z.object({
    treasuryAccountId: z.uuid(),
    method: z.enum(["CASH", "MOBILE_MONEY", "CARD", "BANK_TRANSFER", "CHEQUE"]),
    amount: z.number().int().positive(),
    reference: z.string().optional(),
  })).default([]),
});

@Controller("sales")
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Roles("OWNER", "SITE_MANAGER", "CASHIER")
  @Post()
  async create(@Tenant() t: TenantContext, @Body() body: unknown) {
    return toJson(await this.sales.create(t, parse(SaleSchema, body)));
  }

  @Roles("OWNER", "SITE_MANAGER")
  @Post(":id/credit-note")
  async creditNote(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().min(3, "Motif obligatoire") }), body);
    return toJson(await this.sales.creditNote(t, id, reason));
  }

  @Get()
  async list(
    @Tenant() t: TenantContext,
    @Query("siteId") siteId?: string, @Query("from") from?: string, @Query("to") to?: string,
    @Query("docType") docType?: "TICKET" | "INVOICE" | "CREDIT_NOTE",
  ) {
    return toJson(await this.sales.list(t, { siteId, from, to, docType }));
  }

  @Get(":id")
  async get(@Tenant() t: TenantContext, @Param("id") id: string) {
    return toJson(await this.sales.get(t, id));
  }
}
