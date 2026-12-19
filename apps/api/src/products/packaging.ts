import { BadRequestException } from "@nestjs/common";
import { roundXof } from "@korban/domain";

interface PackProduct {
  name: string;
  baseUnit: string;
  purchasePrice: bigint;
  salePrice: bigint;
  units: Array<{ unit: string; factor: unknown; purchasePrice: bigint | null; salePrice: bigint | null }>;
}

export interface Pack {
  /** Conditionnement utilisé sur la ligne (ex. « carton »), ou l'unité de base. */
  unit: string;
  /** Nombre d'unités de base dans un conditionnement (1 pour l'unité de base). */
  factor: number;
  /** Prix d'achat par défaut d'un conditionnement. */
  purchasePrice: number;
  /** Prix de vente par défaut d'un conditionnement. */
  salePrice: number;
}

const norm = (s: string) => s.trim().toLocaleLowerCase("fr");

/**
 * Conditionnement d'une ligne d'achat ou de vente. Sans unité, ou avec l'unité de base, c'est l'unité de base.
 * Le stock reste toujours compté en unités de base : quantité × contenance.
 */
export function resolvePack(product: PackProduct, unit?: string): Pack {
  if (!unit || norm(unit) === norm(product.baseUnit)) {
    return { unit: product.baseUnit, factor: 1, purchasePrice: Number(product.purchasePrice), salePrice: Number(product.salePrice) };
  }
  const conv = product.units.find((u) => norm(u.unit) === norm(unit));
  if (!conv) throw new BadRequestException(`« ${product.name} » n'a pas de conditionnement « ${unit} »`);
  const factor = Number(conv.factor);
  return {
    unit: conv.unit,
    factor,
    purchasePrice: conv.purchasePrice != null ? Number(conv.purchasePrice) : roundXof(Number(product.purchasePrice) * factor),
    salePrice: conv.salePrice != null ? Number(conv.salePrice) : roundXof(Number(product.salePrice) * factor),
  };
}

/** Arrondi des quantités de stock au millième (kg, litre). */
export const round3 = (n: number) => Math.round(n * 1000) / 1000;
