import type { Prisma } from "../generated/prisma/client.ts";

/**
 * Attribue le prochain numéro d'une séquence (factures, tickets, écritures).
 * L'incrément est fait dans la transaction appelante : si elle échoue, le numéro
 * n'est pas consommé, d'où une numérotation continue et sans trou.
 */
export async function nextNumber(tx: Prisma.TransactionClient, companyId: string, key: string): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ value: number }>>`
    INSERT INTO "DocumentSequence" ("companyId", key, next) VALUES (${companyId}, ${key}, 2)
    ON CONFLICT ("companyId", key) DO UPDATE SET next = "DocumentSequence".next + 1
    RETURNING next - 1 AS value`;
  const value = rows[0]?.value;
  if (value === undefined) throw new Error(`Séquence ${key} indisponible`);
  return Number(value);
}
