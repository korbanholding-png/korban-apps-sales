import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";
import { PurchasesService } from "./purchases.service.ts";

const money = z.number().int().nonnegative();

const OrderSchema = z.object({
  siteId: z.uuid(),
  supplierId: z.uuid().optional(),
  supplierRef: z.string().optional(),
  freightHt: money.optional(),
  customsDuties: money.optional(),
  lines: z.array(z.object({
    productId: z.uuid(), quantity: z.number().positive(), unit: z.string().min(1).optional(), unitCost: money.optional(), vatRateBp: z.number().int().min(0).max(10000).optional(),
  })).min(1),
});

const ReceiveSchema = z.object({
  date: z.iso.date().optional(),
  vatOnFreight: money.optional(),
  lines: z.array(z.object({
    lineId: z.uuid(), quantity: z.number().positive(), lotNumber: z.string().optional(), expiryDate: z.iso.date().optional(),
  })).min(1),
});

const PaySchema = z.object({
  treasuryAccountId: z.uuid(), amount: z.number().int().positive(), date: z.iso.date().optional(), reference: z.string().optional(),
});

@Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
@Controller("purchases")
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get()
  async list(@Tenant() t: TenantContext, @Query("status") status?: string) {
    return toJson(await this.purchases.list(t, { status }));
  }

  @Get(":id")
  async get(@Tenant() t: TenantContext, @Param("id") id: string) {
    return toJson(await this.purchases.get(t, id));
  }

  @Post()
  async order(@Tenant() t: TenantContext, @Body() body: unknown) {
    return toJson(await this.purchases.order(t, parse(OrderSchema, body)));
  }

  @Post(":id/receive")
  async receive(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    return toJson(await this.purchases.receive(t, id, parse(ReceiveSchema, body)));
  }

  @Roles("OWNER", "ACCOUNTANT")
  @Post(":id/pay")
  async pay(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    return toJson(await this.purchases.pay(t, id, parse(PaySchema, body)));
  }
}
