import { HttpException, HttpStatus } from "@nestjs/common";
import { limitReached, type LimitKey } from "@korban/domain";
import type { PrismaService } from "../common/prisma.service.ts";
import type { TenantContext } from "../common/tenant.ts";

type Db = Pick<PrismaService, "membership" | "site" | "product">;

/** Usage actuel de l'entreprise, compté comme les limites des offres. */
export async function usage(db: Db, companyId: string): Promise<Record<LimitKey, number>> {
  const [users, sites, products] = await Promise.all([
    db.membership.count({ where: { companyId } }),
    db.site.count({ where: { companyId, active: true } }),
    db.product.count({ where: { companyId, active: true } }),
  ]);
  return { users, sites, products };
}

const LABELS: Record<LimitKey, string> = { users: "utilisateurs", sites: "sites", products: "produits actifs" };

/** Refuse l'ajout si la limite de l'offre est atteinte (HTTP 402, code PLAN_LIMIT). */
export async function assertLimit(db: Db, t: TenantContext, key: LimitKey, adding = 1): Promise<void> {
  const current = (await usage(db, t.companyId))[key];
  const max = limitReached(t.plan, key, current, adding);
  if (max !== null) {
    throw new HttpException(
      {
        statusCode: HttpStatus.PAYMENT_REQUIRED,
        code: "PLAN_LIMIT",
        limit: key,
        max,
        message: `Votre offre ${t.plan.code} est limitée à ${max} ${LABELS[key]}. Passez à une offre supérieure pour en ajouter.`,
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
}
