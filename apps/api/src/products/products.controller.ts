import { Body, Controller, Get, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";

const money = z.number().int().nonnegative();

const ProductSchema = z.object({
  sku: z.string().min(1),
  barcode: z.string().min(4).optional(),
  name: z.string().min(2),
  categoryId: z.uuid().optional(),
  parentId: z.uuid().optional(),
  variantLabel: z.string().optional(),
  baseUnit: z.string().default("pièce"),
  saleKind: z.enum(["GOODS", "FINISHED_GOODS", "SERVICES"]).default("GOODS"),
  purchasePrice: money.default(0),
  salePrice: money,
  pricesIncludeVat: z.boolean().default(true),
  vatRateBp: z.number().int().min(0).max(10000).default(1800),
  trackLots: z.boolean().default(false),
  trackStock: z.boolean().default(true),
  reorderThreshold: z.number().nonnegative().default(0),
  units: z.array(z.object({ unit: z.string(), factor: z.number().positive(), barcode: z.string().optional() })).default([]),
});

@Controller("products")
export class ProductsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Tenant() t: TenantContext, @Query("q") q?: string) {
    const products = await this.prisma.product.findMany({
      where: {
        companyId: t.companyId,
        active: true,
        ...(q
          ? { OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
              { barcode: q },
            ] }
          : {}),
      },
      // Conditionnements (cartons) inclus : la caisse mobile les scanne hors-ligne.
      include: { units: true },
      orderBy: { name: "asc" },
      // Recherche : 100 résultats ; catalogue complet pour la copie hors-ligne de la caisse.
      take: q ? 100 : 5000,
    });
    return toJson(products);
  }

  /** Recherche par code-barres, y compris celui d'un conditionnement (carton). */
  @Get("barcode/:code")
  async byBarcode(@Tenant() t: TenantContext, @Param("code") code: string) {
    const product = await this.prisma.product.findFirst({ where: { companyId: t.companyId, barcode: code } });
    if (product) return toJson({ product, unit: product.baseUnit, factor: 1 });
    const conversion = await this.prisma.unitConversion.findFirst({
      where: { barcode: code, product: { companyId: t.companyId } },
      include: { product: true },
    });
    if (!conversion) throw new NotFoundException("Aucun produit pour ce code-barres");
    return toJson({ product: conversion.product, unit: conversion.unit, factor: Number(conversion.factor) });
  }

  @Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
  @Post()
  async create(@Tenant() t: TenantContext, @Body() body: unknown) {
    const { units, purchasePrice, salePrice, ...input } = parse(ProductSchema, body);
    const product = await this.prisma.product.create({
      data: {
        ...input,
        companyId: t.companyId,
        purchasePrice: BigInt(purchasePrice),
        salePrice: BigInt(salePrice),
        units: { create: units },
      },
      include: { units: true },
    });
    return toJson(product);
  }
}
