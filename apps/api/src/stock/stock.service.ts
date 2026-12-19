import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { averageUnitCost, issue, receive, roundXof, type StockPosition } from "@korban/domain";
import type { MovementType, Prisma } from "../generated/prisma/client.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { assertSiteAccess, type TenantContext } from "../common/tenant.ts";

type Tx = Prisma.TransactionClient;

export interface MovementRequest {
  siteId: string;
  productId: string;
  type: MovementType;
  /** Quantité signée : positive pour une entrée, négative pour une sortie. */
  quantity: number;
  /** Coût unitaire d'une entrée ; ignoré pour une sortie (CMUP). */
  unitCost?: number;
  /** Coût total exact d'une entrée (ex. carton de 15 à 2 900 F), prioritaire sur unitCost. */
  totalCost?: number;
  lotNumber?: string;
  expiryDate?: string;
  reason?: string;
  sourceType?: string;
  sourceId?: string;
  transferId?: string;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  /** Enregistre un mouvement dans sa propre transaction. */
  record(t: TenantContext, req: MovementRequest) {
    return this.prisma.$transaction((tx) => this.apply(tx, t, req));
  }

  /**
   * Applique un mouvement à l'intérieur d'une transaction existante (vente, réception, transfert) :
   * verrouille la position de stock, valorise au CMUP, écrit le mouvement immuable.
   */
  async apply(tx: Tx, t: TenantContext, req: MovementRequest) {
    assertSiteAccess(t, req.siteId);
    if (req.quantity === 0) throw new BadRequestException("Quantité nulle");
    const [site, product] = await Promise.all([
      tx.site.findFirst({ where: { id: req.siteId, companyId: t.companyId } }),
      tx.product.findFirst({ where: { id: req.productId, companyId: t.companyId } }),
    ]);
    if (!site) throw new NotFoundException("Site introuvable");
    if (!product) throw new NotFoundException("Produit introuvable");
    if (!product.trackStock) throw new BadRequestException(`« ${product.name} » n'est pas suivi en stock`);

    let lotId: string | null = null;
    if (product.trackLots) {
      if (!req.lotNumber) throw new BadRequestException(`Numéro de lot obligatoire pour « ${product.name} »`);
      const lot = await tx.lot.upsert({
        where: { productId_lotNumber: { productId: product.id, lotNumber: req.lotNumber } },
        create: {
          productId: product.id,
          lotNumber: req.lotNumber,
          expiryDate: req.expiryDate ? new Date(req.expiryDate) : null,
        },
        update: {},
      });
      lotId = lot.id;
    }
    const lotKey = lotId ?? "";

    const level = await tx.stockLevel.upsert({
      where: { productId_siteId_lotKey: { productId: product.id, siteId: site.id, lotKey } },
      create: { productId: product.id, siteId: site.id, lotKey, lotId },
      update: {},
    });
    // Verrou de ligne : deux caisses qui vendent le même article ne se marchent pas dessus.
    await tx.$queryRaw`SELECT id FROM "StockLevel" WHERE id = ${level.id} FOR UPDATE`;
    const locked = await tx.stockLevel.findUniqueOrThrow({ where: { id: level.id } });
    const position: StockPosition = { quantity: Number(locked.quantity), value: Number(locked.value) };

    let next: StockPosition;
    let totalCost: number;
    let unitCost: number;
    try {
      if (req.quantity > 0) {
        unitCost =
          req.unitCost ??
          (position.quantity > 0 ? roundXof(averageUnitCost(position)) : Number(product.purchasePrice));
        if (req.totalCost !== undefined) {
          totalCost = Math.round(req.totalCost);
          next = { quantity: position.quantity + req.quantity, value: position.value + totalCost };
          unitCost = roundXof(totalCost / req.quantity);
        } else {
          next = receive(position, req.quantity, unitCost);
          totalCost = next.value - position.value;
        }
      } else {
        const out = issue(position, -req.quantity);
        next = out.position;
        totalCost = -out.cost;
        unitCost = roundXof(out.cost / -req.quantity);
      }
    } catch (e) {
      throw new BadRequestException(`« ${product.name} » : ${(e as Error).message}`);
    }

    await tx.stockLevel.update({
      where: { id: level.id },
      data: { quantity: round3(next.quantity), value: BigInt(next.value) },
    });
    return tx.stockMovement.create({
      data: {
        companyId: t.companyId,
        siteId: site.id,
        productId: product.id,
        lotId,
        type: req.type,
        quantity: round3(req.quantity),
        unitCost: BigInt(unitCost),
        totalCost: BigInt(totalCost),
        reason: req.reason ?? null,
        sourceType: req.sourceType ?? null,
        sourceId: req.sourceId ?? null,
        transferId: req.transferId ?? null,
        userId: t.userId,
      },
    });
  }

  /** Transfert entre sites : sortie au CMUP du site d'origine, entrée au même coût à l'arrivée. */
  transfer(t: TenantContext, req: { fromSiteId: string; toSiteId: string; productId: string; quantity: number; lotNumber?: string }) {
    if (req.fromSiteId === req.toSiteId) throw new BadRequestException("Sites d'origine et d'arrivée identiques");
    if (!(req.quantity > 0)) throw new BadRequestException("Quantité invalide");
    const transferId = crypto.randomUUID();
    return this.prisma.$transaction(async (tx) => {
      const out = await this.apply(tx, t, {
        siteId: req.fromSiteId, productId: req.productId, type: "TRANSFER_OUT",
        quantity: -req.quantity, lotNumber: req.lotNumber, transferId,
      });
      const inbound = await this.apply(tx, t, {
        siteId: req.toSiteId, productId: req.productId, type: "TRANSFER_IN",
        quantity: req.quantity, unitCost: Number(out.unitCost), lotNumber: req.lotNumber, transferId,
      });
      return { transferId, out, in: inbound };
    });
  }

  async levels(t: TenantContext, siteId?: string) {
    if (siteId) assertSiteAccess(t, siteId);
    return this.prisma.stockLevel.findMany({
      where: {
        product: { companyId: t.companyId },
        ...(siteId ? { siteId } : t.siteIds ? { siteId: { in: t.siteIds } } : {}),
      },
      include: {
        product: { select: { name: true, sku: true, baseUnit: true, reorderThreshold: true } },
        site: { select: { name: true } },
        lot: { select: { lotNumber: true, expiryDate: true } },
      },
      orderBy: [{ site: { name: "asc" } }, { product: { name: "asc" } }],
    });
  }

  /** Alertes : ruptures, stocks sous le seuil, lots qui périment dans `days` jours. */
  async alerts(t: TenantContext, days = 30) {
    const levels = await this.levels(t);
    const byProductSite = new Map<string, { productName: string; siteName: string; quantity: number; threshold: number }>();
    for (const l of levels) {
      const key = `${l.productId}:${l.siteId}`;
      const cur = byProductSite.get(key) ?? {
        productName: l.product.name, siteName: l.site.name, quantity: 0, threshold: Number(l.product.reorderThreshold),
      };
      cur.quantity += Number(l.quantity);
      byProductSite.set(key, cur);
    }
    const stock = [...byProductSite.values()]
      .filter((s) => s.quantity <= 0 || s.quantity < s.threshold)
      .map((s) => ({ kind: s.quantity <= 0 ? "OUT_OF_STOCK" : "LOW_STOCK", ...s }));

    const limit = new Date(Date.now() + days * 86_400_000);
    const expiring = levels
      .filter((l) => l.lot?.expiryDate && l.lot.expiryDate <= limit && Number(l.quantity) > 0)
      .map((l) => ({
        kind: l.lot!.expiryDate! < new Date() ? "EXPIRED" : "EXPIRING",
        productName: l.product.name,
        siteName: l.site.name,
        lotNumber: l.lot!.lotNumber,
        expiryDate: l.lot!.expiryDate!.toISOString().slice(0, 10),
        quantity: Number(l.quantity),
      }));
    return [...stock, ...expiring];
  }
}
