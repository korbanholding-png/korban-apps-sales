import { BadRequestException, Injectable } from "@nestjs/common";
import { assertBalanced, type JournalEntry as DomainEntry } from "@korban/domain";
import type { Prisma } from "../generated/prisma/client.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { nextNumber } from "../common/sequences.ts";
import type { TenantContext } from "../common/tenant.ts";
import { fiscalScope } from "./scope.ts";

type Tx = Prisma.TransactionClient;

const thirdPartyType = (account: string) =>
  account.startsWith("411") ? "CUSTOMER" : account.startsWith("401") ? "SUPPLIER" : null;

@Injectable()
export class AccountingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Passe une écriture générée par les règles métier : exercice ouvert, mois non verrouillé,
   * numéro continu par journal et par exercice. Appelé dans la transaction de l'opération d'origine.
   */
  async post(tx: Tx, t: TenantContext, entry: DomainEntry, source: { type: string; id: string }, opts: { allowLockedMonth?: boolean } = {}) {
    assertBalanced(entry);
    const date = new Date(`${entry.date}T00:00:00Z`);
    const fy = await tx.fiscalYear.findFirst({
      where: { companyId: t.companyId, startsOn: { lte: date }, endsOn: { gte: date } },
    });
    if (!fy) throw new BadRequestException(`Aucun exercice comptable ne couvre le ${entry.date}`);
    if (fy.status === "LOCKED") throw new BadRequestException("Exercice clôturé : écriture impossible");
    // Seuls les à-nouveaux, passés à la clôture de l'exercice précédent, peuvent entrer dans un mois déjà clôturé.
    if (fy.lockedMonths.includes(entry.date.slice(0, 7)) && !(opts.allowLockedMonth && entry.journal === "AN")) {
      throw new BadRequestException(`Le mois ${entry.date.slice(0, 7)} est clôturé`);
    }
    await this.assertCashNotNegative(tx, t, entry);
    const number = await nextNumber(tx, t.companyId, `JE-${fy.id}-${entry.journal}`);
    return tx.journalEntry.create({
      data: {
        companyId: t.companyId,
        fiscalYearId: fy.id,
        journal: entry.journal,
        number,
        entryDate: date,
        pieceRef: entry.pieceRef,
        label: entry.label,
        sourceType: source.type,
        sourceId: source.id,
        createdById: t.userId,
        lines: {
          create: entry.lines.map((l) => ({
            accountCode: l.account,
            thirdPartyType: l.thirdPartyId ? thirdPartyType(l.account) : null,
            thirdPartyId: l.thirdPartyId ?? null,
            label: l.label,
            debit: BigInt(l.debit),
            credit: BigInt(l.credit),
          })),
        },
      },
    });
  }

  /**
   * Une caisse (57x) ne peut pas avoir un solde créditeur : on ne sort pas plus d'espèces qu'il n'y en a.
   * Un solde créditeur en caisse est une anomalie relevée par tout contrôle fiscal.
   */
  private async assertCashNotNegative(tx: Tx, t: TenantContext, entry: DomainEntry) {
    const net = new Map<string, number>();
    for (const l of entry.lines) {
      if (l.account.startsWith("57")) net.set(l.account, (net.get(l.account) ?? 0) + l.debit - l.credit);
    }
    for (const [account, change] of net) {
      if (change >= 0) continue;
      // Verrou sur le compte de trésorerie : deux sorties simultanées ne peuvent pas vider la caisse deux fois.
      await tx.$queryRaw`SELECT id FROM "TreasuryAccount" WHERE "companyId" = ${t.companyId} AND "accountCode" = ${account} FOR UPDATE`;
      const [row] = await tx.$queryRaw<Array<{ balance: bigint | null }>>`
        SELECT SUM(l.debit - l.credit)::bigint AS balance
        FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId"
        WHERE e."companyId" = ${t.companyId} AND l."accountCode" = ${account}`;
      const balance = Number(row?.balance ?? 0);
      if (balance + change < 0) {
        throw new BadRequestException(`Espèces insuffisantes en caisse ${account} : solde ${balance} F, sortie ${-change} F`);
      }
    }
  }

  /**
   * Balance générale à 6 colonnes sur une période : soldes d'ouverture, mouvements, soldes de clôture.
   * Les soldes sont présentés au débit ou au crédit selon leur sens.
   */
  async trialBalance(t: TenantContext, from: string, to: string) {
    const { ids, warnings } = await fiscalScope(this.prisma, t.companyId, to);
    const rows = await this.prisma.$queryRaw<
      Array<{ code: string; label: string | null; before_d: bigint; before_c: bigint; period_d: bigint; period_c: bigint }>
    >`
      SELECT l."accountCode" AS code, a.label,
        COALESCE(SUM(CASE WHEN e."entryDate" < ${from}::date THEN l.debit END), 0)::bigint AS before_d,
        COALESCE(SUM(CASE WHEN e."entryDate" < ${from}::date THEN l.credit END), 0)::bigint AS before_c,
        COALESCE(SUM(CASE WHEN e."entryDate" >= ${from}::date THEN l.debit END), 0)::bigint AS period_d,
        COALESCE(SUM(CASE WHEN e."entryDate" >= ${from}::date THEN l.credit END), 0)::bigint AS period_c
      FROM "JournalLine" l
      JOIN "JournalEntry" e ON e.id = l."entryId"
      LEFT JOIN "LedgerAccount" a ON a."companyId" = e."companyId" AND a.code = l."accountCode"
      WHERE e."companyId" = ${t.companyId} AND e."entryDate" <= ${to}::date AND e."fiscalYearId" = ANY(${ids}::text[])
      GROUP BY l."accountCode", a.label
      ORDER BY l."accountCode"`;
    const side = (d: number, c: number) => (d >= c ? { debit: d - c, credit: 0 } : { debit: 0, credit: c - d });
    const accounts = rows.map((r) => {
      const bd = Number(r.before_d), bc = Number(r.before_c), pd = Number(r.period_d), pc = Number(r.period_c);
      return {
        code: r.code,
        label: r.label ?? "",
        opening: side(bd, bc),
        movements: { debit: pd, credit: pc },
        closing: side(bd + pd, bc + pc),
      };
    });
    const sum = (f: (a: (typeof accounts)[number]) => number) => accounts.reduce((s, a) => s + f(a), 0);
    return {
      from, to, accounts, warnings,
      totals: {
        opening: { debit: sum((a) => a.opening.debit), credit: sum((a) => a.opening.credit) },
        movements: { debit: sum((a) => a.movements.debit), credit: sum((a) => a.movements.credit) },
        closing: { debit: sum((a) => a.closing.debit), credit: sum((a) => a.closing.credit) },
      },
    };
  }

  /** Grand livre d'un compte (ou d'une racine, ex. 411) avec solde progressif. */
  async ledger(t: TenantContext, accountPrefix: string, from: string, to: string) {
    const lines = await this.prisma.journalLine.findMany({
      where: {
        accountCode: { startsWith: accountPrefix },
        entry: { companyId: t.companyId, entryDate: { gte: new Date(from), lte: new Date(to) } },
      },
      include: { entry: { select: { journal: true, number: true, entryDate: true, pieceRef: true } } },
      orderBy: [{ entry: { entryDate: "asc" } }, { entry: { number: "asc" } }],
    });
    let balance = 0;
    return lines.map((l) => {
      balance += Number(l.debit) - Number(l.credit);
      return {
        date: l.entry.entryDate.toISOString().slice(0, 10),
        journal: l.entry.journal,
        number: l.entry.number,
        pieceRef: l.entry.pieceRef,
        account: l.accountCode,
        label: l.label,
        debit: Number(l.debit),
        credit: Number(l.credit),
        balance,
      };
    });
  }
}
