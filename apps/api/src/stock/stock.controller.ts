import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { RequiresFeature, Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";
import { ReorderService } from "./reorder.service.ts";
import { StockReportService } from "./stock-report.service.ts";
import { StockService } from "./stock.service.ts";

const qty = z.number().positive();

const MovementSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(["RECEIPT", "OPENING", "CUSTOMER_RETURN"]),
    siteId: z.uuid(), productId: z.uuid(), quantity: qty,
    unitCost: z.number().int().nonnegative(),
    lotNumber: z.string().optional(), expiryDate: z.iso.date().optional(), reason: z.string().optional(),
  }),
  z.object({
    type: z.enum(["LOSS", "INTERNAL_USE", "SUPPLIER_RETURN"]),
    siteId: z.uuid(), productId: z.uuid(), quantity: qty,
    lotNumber: z.string().optional(), reason: z.string().min(2, "Motif obligatoire"),
  }),
  z.object({
    type: z.literal("ADJUSTMENT"),
    siteId: z.uuid(), productId: z.uuid(),
    /** Écart d'inventaire signé. */
    quantity: z.number().refine((n) => n !== 0, "Écart nul"),
    lotNumber: z.string().optional(), reason: z.string().min(2, "Motif obligatoire"),
  }),
]);

const TransferSchema = z.object({
  fromSiteId: z.uuid(), toSiteId: z.uuid(), productId: z.uuid(), quantity: qty, lotNumber: z.string().optional(),
});

@Controller("stock")
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly report_: StockReportService,
    private readonly reorder: ReorderService,
  ) {}

  /** Prévisions de réapprovisionnement : quoi commander, combien et quand. */
  @RequiresFeature("reorder")
  @Get("reorder")
  reorderSuggestions(
    @Tenant() t: TenantContext,
    @Query("siteId") siteId?: string,
    @Query("window") window?: string,
    @Query("cover") cover?: string,
    @Query("safety") safety?: string,
  ) {
    const o = parse(z.object({
      siteId: z.uuid().optional(),
      windowDays: z.coerce.number().int().min(7).max(365).default(60),
      coverDays: z.coerce.number().int().min(1).max(180).default(30),
      safetyDays: z.coerce.number().int().min(0).max(60).default(3),
    }), { siteId: siteId || undefined, windowDays: window, coverDays: cover, safetyDays: safety });
    return this.reorder.suggestions(t, o);
  }

  @Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
  @Post("movements")
  async move(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(MovementSchema, body);
    const outgoing = input.type === "LOSS" || input.type === "INTERNAL_USE" || input.type === "SUPPLIER_RETURN";
    return toJson(await this.stock.record(t, { ...input, quantity: outgoing ? -input.quantity : input.quantity }));
  }

  @Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
  @Post("transfers")
  async transfer(@Tenant() t: TenantContext, @Body() body: unknown) {
    return toJson(await this.stock.transfer(t, parse(TransferSchema, body)));
  }

  @Get("levels")
  async levels(@Tenant() t: TenantContext, @Query("siteId") siteId?: string) {
    return toJson(await this.stock.levels(t, siteId));
  }

  /** État du stock sur une période : initial, entrées, sorties, final, valeurs d'achat et de vente. */
  @Get("report")
  report(@Tenant() t: TenantContext, @Query("from") from?: string, @Query("to") to?: string, @Query("siteId") siteId?: string) {
    return this.report_.summary(t, { from, to, siteId });
  }

  /** Fiche de stock d'un article. */
  @Get("card/:productId")
  card(@Tenant() t: TenantContext, @Param("productId") productId: string, @Query("from") from?: string, @Query("to") to?: string, @Query("siteId") siteId?: string) {
    return this.report_.card(t, productId, { from, to, siteId });
  }

  @Get("alerts")
  alerts(@Tenant() t: TenantContext, @Query("days") days?: string) {
    return this.stock.alerts(t, days ? Number(days) : 30);
  }
}
