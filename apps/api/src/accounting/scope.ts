import type { PrismaService } from "../common/prisma.service.ts";

/**
 * Exercices à prendre en compte pour des soldes à une date : l'exercice de la date et les exercices
 * antérieurs non encore clôturés. Un exercice clôturé est repris par les à-nouveaux de l'exercice suivant :
 * le compter aussi ferait double emploi.
 */
export async function fiscalScope(prisma: PrismaService, companyId: string, at: string) {
  const years = await prisma.fiscalYear.findMany({ where: { companyId, startsOn: { lte: new Date(at) } }, orderBy: { startsOn: "desc" } });
  const ids: string[] = [];
  const warnings: string[] = [];
  for (const [i, fy] of years.entries()) {
    if (i > 0 && fy.status === "LOCKED") break;
    ids.push(fy.id);
    if (i > 0) warnings.push(`L'exercice ${fy.startsOn.toISOString().slice(0, 4)} n'est pas clôturé : ses soldes sont repris tels quels.`);
  }
  return { ids, warnings };
}
