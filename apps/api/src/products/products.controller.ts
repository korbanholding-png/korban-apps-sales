import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { assertLimit } from "../subscription/limits.ts";
import { parse, toJson } from "../common/validation.ts";

const money = z.number().int().nonnegative();

/** Conditionnement : « 1 carton = 15 gobelets », avec son code-barres et ses prix propres éventuels. */
const PackSchema = z.object({
  unit: z.string().trim().min(1),
  factor: z.number().positive(),
  barcode: z.string().min(4).optional(),
  purchasePrice: money.optional(),
  salePrice: money.optional(),
});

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
  units: z.array(PackSchema).default([]),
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
      include: { units: { orderBy: { factor: "asc" } } },
      orderBy: { name: "asc" },
      // Recherche : 100 résultats ; catalogue complet pour la copie hors-ligne de la caisse.
      take: q ? 100 : 5000,
    });
    return toJson(products);
  }

  /** Recherche par code-barres, y compris celui d'un conditionnement (carton). */
  @Get("barcode/:code")
  async byBarcode(@Tenant() t: TenantContext, @Param("code") code: string) {
    const product = await this.prisma.product.findFirst({ where: { companyId: t.companyId, barcode: code }, include: { units: true } });
    if (product) return toJson({ product, unit: product.baseUnit, factor: 1 });
    const conversion = await this.prisma.unitConversion.findFirst({
      where: { barcode: code, product: { companyId: t.companyId } },
      include: { product: { include: { units: true } } },
    });
    if (!conversion) throw new NotFoundException("Aucun produit pour ce code-barres");
    return toJson({ product: conversion.product, unit: conversion.unit, factor: Number(conversion.factor) });
  }

  @Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
  @Post()
  async create(@Tenant() t: TenantContext, @Body() body: unknown) {
    const { units, purchasePrice, salePrice, ...input } = parse(ProductSchema, body);
    await assertLimit(this.prisma, t, "products");
    const product = await this.prisma.product.create({
      data: {
        ...input,
        companyId: t.companyId,
        purchasePrice: BigInt(purchasePrice),
        salePrice: BigInt(salePrice),
        units: { create: checkUnits(units, input.baseUnit).map((u) => ({ ...u, purchasePrice: toBig(u.purchasePrice), salePrice: toBig(u.salePrice) })) },
      },
      include: { units: true },
    });
    return toJson(product);
  }

  /** Remplace les conditionnements d'un produit (les lignes déjà enregistrées gardent leur contenance). */
  @Roles("OWNER", "SITE_MANAGER", "STOREKEEPER")
  @Put(":id/units")
  async setUnits(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    const { baseUnit, units } = parse(z.object({ baseUnit: z.string().trim().min(1).optional(), units: z.array(PackSchema) }), body);
    const product = await this.prisma.product.findFirst({ where: { id, companyId: t.companyId } });
    if (!product) throw new NotFoundException("Produit introuvable");
    const data = checkUnits(units, baseUnit ?? product.baseUnit);
    return toJson(await this.prisma.$transaction(async (tx) => {
      if (baseUnit && baseUnit !== product.baseUnit) {
        const moved = await tx.stockMovement.count({ where: { productId: id } });
        if (moved > 0) throw new BadRequestException("L'unité de stock ne peut plus changer : ce produit a déjà des mouvements");
        await tx.product.update({ where: { id }, data: { baseUnit } });
      }
      await tx.unitConversion.deleteMany({ where: { productId: id } });
      await tx.unitConversion.createMany({ data: data.map((u) => ({ ...u, productId: id, purchasePrice: toBig(u.purchasePrice), salePrice: toBig(u.salePrice) })) });
      return tx.product.findUniqueOrThrow({ where: { id }, include: { units: { orderBy: { factor: "asc" } } } });
    }));
  }
}

const toBig = (n?: number) => (n === undefined ? null : BigInt(n));

function checkUnits<T extends { unit: string; factor: number; purchasePrice?: number; salePrice?: number }>(units: T[], baseUnit: string) {
  const seen = new Set<string>();
  for (const u of units) {
    const k = u.unit.toLocaleLowerCase("fr");
    if (k === baseUnit.toLocaleLowerCase("fr")) throw new BadRequestException(`« ${u.unit} » est déjà l'unité de stock`);
    if (seen.has(k)) throw new BadRequestException(`Conditionnement « ${u.unit} » en double`);
    seen.add(k);
  }
  return units;
}
