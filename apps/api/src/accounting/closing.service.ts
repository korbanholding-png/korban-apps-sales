import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  balanceSheet, incomeStatement, netResult, stockVariationEntry, vatSettlementEntry,
  type Balances, type JournalEntry as DomainEntry,
} from "@korban/domain";
import type { FiscalYear, Prisma } from "../generated/prisma/client.ts";
import { PrismaService } from "../common/prisma.service.ts";
import type { TenantContext } from "../common/tenant.ts";
import { AccountingService } from "./accounting.service.ts";
import { fiscalScope } from "./scope.ts";

type Tx = Prisma.TransactionClient;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const today = () => iso(new Date());
/** Dernier jour du mois AAAA-MM. */
const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return iso(new Date(Date.UTC(y, m, 0)));
};
/** Mois AAAA-MM d'un exercice, dans l'ordre. */
function monthsOf(fy: Pick<FiscalYear, "startsOn" | "endsOn">) {
  const out: string[] = [];
  const d = new Date(Date.UTC(fy.startsOn.getUTCFullYear(), fy.startsOn.getUTCMonth(), 1));
  while (d <= fy.endsOn) {
    out.push(iso(d).slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

/**
 * Clôtures et états financiers SYSCOHADA.
 * - Clôture mensuelle : centralisation de la TVA (443x, 445x → 4441 ou 4449), puis le mois devient intangible.
 * - Clôture annuelle : derniers mois, variation de stock (inventaire intermittent), verrouillage de l'exercice,
 *   ouverture de l'exercice suivant et écriture d'à-nouveaux (classes 1 à 5, résultat en 131 ou 139).
 */
@Injectable()
export class ClosingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounting: AccountingService,
  ) {}

  async periods(t: TenantContext) {
    const years = await this.prisma.fiscalYear.findMany({ where: { companyId: t.companyId }, orderBy: { startsOn: "asc" } });
    return years.map((fy) => ({
      id: fy.id,
      startsOn: iso(fy.startsOn),
      endsOn: iso(fy.endsOn),
      status: fy.status,
      months: monthsOf(fy).map((m) => ({ month: m, locked: fy.status === "LOCKED" || fy.lockedMonths.includes(m) })),
    }));
  }

  /** Clôture mensuelle, dans l'ordre des mois et une fois le mois terminé. Irréversible (AUDCIF, intangibilité). */
  closeMonth(t: TenantContext, month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException("Mois attendu au format AAAA-MM");
    return this.prisma.$transaction(async (tx) => {
      const fy = await this.lockYear(tx, t, monthEnd(month));
      const months = monthsOf(fy);
      const lastOfYear = months.at(-1) === month;
      if (lastOfYear) throw new BadRequestException("Le dernier mois de l'exercice se clôture avec la clôture annuelle (inventaire)");
      await this.closeMonthIn(tx, t, fy, month);
      return { month, locked: true };
    });
  }

  /**
   * Clôture annuelle. `closingStockValue` : valeur du stock final selon l'inventaire physique ;
   * par défaut, la valeur au CMUP des mouvements de stock jusqu'à la fin de l'exercice.
   */
  closeYear(t: TenantContext, fiscalYearId: string, req: { closingStockValue?: number }) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId: t.companyId } });
      if (!found) throw new NotFoundException("Exercice introuvable");
      const fy = await this.lockYear(tx, t, iso(found.endsOn));
      const end = iso(fy.endsOn);
      if (end >= today()) throw new BadRequestException(`L'exercice se termine le ${end} : clôture possible à partir du lendemain`);
      const earlier = await tx.fiscalYear.count({ where: { companyId: t.companyId, startsOn: { lt: fy.startsOn }, status: "OPEN" } });
      if (earlier > 0) throw new BadRequestException("Clôturez d'abord l'exercice précédent");

      const months = monthsOf(fy);
      for (const m of months.slice(0, -1)) {
        const current = await tx.fiscalYear.findUniqueOrThrow({ where: { id: fy.id } });
        if (!current.lockedMonths.includes(m)) await this.closeMonthIn(tx, t, current, m);
      }
      const last = months.at(-1)!;
      // Écritures d'inventaire au dernier jour, puis clôture du dernier mois.
      const company = await tx.company.findUniqueOrThrow({ where: { id: t.companyId } });
      let stock: { opening: number; closing: number } | null = null;
      if (company.inventoryMethod === "INTERMITTENT") {
        const opening = (await this.balancesFor(tx, t.companyId, [fy.id], end, ["31"]))["311"] ?? 0;
        const closing = req.closingStockValue ?? (await this.stockValueAt(tx, t.companyId, end));
        const entry = stockVariationEntry({ date: end, pieceRef: `INV-${end.slice(0, 4)}`, openingValue: opening, closingValue: closing });
        if (entry) await this.accounting.post(tx, t, entry, { type: "YearEndInventory", id: fy.id });
        stock = { opening, closing };
      }
      await this.closeMonthIn(tx, t, (await tx.fiscalYear.findUniqueOrThrow({ where: { id: fy.id } })), last);

      // Soldes de clôture et résultat.
      const balances = await this.balancesFor(tx, t.companyId, [fy.id], end);
      const result = netResult(balances);
      await tx.fiscalYear.update({ where: { id: fy.id }, data: { status: "LOCKED", lockedMonths: months } });

      // Exercice suivant et à-nouveaux.
      const nextStart = new Date(fy.endsOn.getTime() + 86_400_000);
      const next =
        (await tx.fiscalYear.findFirst({ where: { companyId: t.companyId, startsOn: nextStart } })) ??
        (await tx.fiscalYear.create({
          data: {
            companyId: t.companyId, startsOn: nextStart,
            endsOn: new Date(Date.UTC(nextStart.getUTCFullYear() + 1, nextStart.getUTCMonth(), nextStart.getUTCDate() - 1)),
            lockedMonths: [],
          },
        }));
      const an = await this.openingEntry(tx, t.companyId, fy.id, end, iso(next.startsOn), result);
      // Les mois du nouvel exercice ont pu être clôturés avant la clôture annuelle : les à-nouveaux y entrent quand même.
      if (an) await this.accounting.post(tx, t, an, { type: "OpeningBalances", id: fy.id }, { allowLockedMonth: true });
      await tx.auditLog.create({
        data: { companyId: t.companyId, userId: t.userId, action: "CLOSE_FISCAL_YEAR", entity: "FiscalYear", entityId: fy.id, details: { result, stock } },
      });
      return { fiscalYearId: fy.id, result, stock, nextFiscalYearId: next.id };
    });
  }

  /** Compte de résultat SYSCOHADA sur une période (à-nouveaux exclus). */
  async incomeStatement(t: TenantContext, from: string, to: string) {
    const scope = await fiscalScope(this.prisma, t.companyId, to);
    const balances = await this.balancesFor(this.prisma, t.companyId, scope.ids, to, ["6", "7", "8"], from);
    return { from, to, ...incomeStatement(balances), warnings: scope.warnings };
  }

  /** Bilan SYSCOHADA à une date. */
  async balanceSheet(t: TenantContext, at: string) {
    const scope = await fiscalScope(this.prisma, t.companyId, at);
    const balances = await this.balancesFor(this.prisma, t.companyId, scope.ids, at);
    return { at, ...balanceSheet(balances), warnings: scope.warnings };
  }

  // ---------------------------------------------------------------------------

  /** Exercice ouvert couvrant la date, verrouillé (FOR UPDATE) pour sérialiser les clôtures. */
  private async lockYear(tx: Tx, t: TenantContext, date: string) {
    const fy = await tx.fiscalYear.findFirst({
      where: { companyId: t.companyId, startsOn: { lte: new Date(date) }, endsOn: { gte: new Date(date) } },
    });
    if (!fy) throw new BadRequestException(`Aucun exercice comptable ne couvre le ${date}`);
    await tx.$queryRaw`SELECT id FROM "FiscalYear" WHERE id = ${fy.id} FOR UPDATE`;
    const locked = await tx.fiscalYear.findUniqueOrThrow({ where: { id: fy.id } });
    if (locked.status === "LOCKED") throw new BadRequestException("Exercice déjà clôturé");
    return locked;
  }

  private async closeMonthIn(tx: Tx, t: TenantContext, fy: FiscalYear, month: string) {
    const months = monthsOf(fy);
    if (!months.includes(month)) throw new BadRequestException(`Le mois ${month} n'appartient pas à l'exercice`);
    if (fy.lockedMonths.includes(month)) throw new BadRequestException(`Le mois ${month} est déjà clôturé`);
    const end = monthEnd(month);
    if (end >= today()) throw new BadRequestException(`Le mois ${month} n'est pas terminé`);
    const before = months.slice(0, months.indexOf(month)).filter((m) => !fy.lockedMonths.includes(m));
    if (before.length) throw new BadRequestException(`Clôturez d'abord ${before[0]}`);

    const company = await tx.company.findUniqueOrThrow({ where: { id: t.companyId } });
    if (company.vatSubject) {
      const b = await this.balancesFor(tx, t.companyId, [fy.id], end, ["443", "445", "4449"]);
      const collected: Record<string, number> = {};
      const deductible: Record<string, number> = {};
      for (const [code, v] of Object.entries(b)) {
        if (code.startsWith("443") && v < 0) collected[code] = -v;
        if (code.startsWith("445") && v > 0) deductible[code] = v;
      }
      const entry = vatSettlementEntry({ date: end, pieceRef: `TVA-${month}`, collected, deductible, carriedCredit: b["4449"] ?? 0 });
      if (entry) await this.accounting.post(tx, t, entry, { type: "VatSettlement", id: `${fy.id}:${month}` });
    }
    await tx.fiscalYear.update({ where: { id: fy.id }, data: { lockedMonths: { push: month } } });
  }

  /**
   * Soldes (débit − crédit) par compte jusqu'à `to`, sur les exercices donnés, éventuellement depuis `from`
   * (sans les à-nouveaux) et limités à des racines de comptes.
   */
  private async balancesFor(db: Tx | PrismaService, companyId: string, fyIds: string[], to: string, prefixes?: string[], from?: string): Promise<Balances> {
    const rows = await db.journalLine.groupBy({
      by: ["accountCode"],
      where: {
        entry: {
          companyId, fiscalYearId: { in: fyIds }, entryDate: { lte: new Date(to), ...(from ? { gte: new Date(from) } : {}) },
          ...(from ? { journal: { not: "AN" } } : {}),
        },
        ...(prefixes ? { OR: prefixes.map((p) => ({ accountCode: { startsWith: p } })) } : {}),
      },
      _sum: { debit: true, credit: true },
    });
    const out: Balances = {};
    for (const r of rows) {
      const v = Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0);
      if (v !== 0) out[r.accountCode] = v;
    }
    return out;
  }

  /** Valeur du stock au CMUP à la fin d'une journée, d'après les mouvements de stock. */
  private async stockValueAt(tx: Tx, companyId: string, date: string) {
    const [row] = await tx.$queryRaw<Array<{ value: bigint | null }>>`
      SELECT SUM(m."totalCost")::bigint AS value FROM "StockMovement" m
      WHERE m."companyId" = ${companyId} AND m."occurredAt" < (${date}::date + 1)`;
    return Number(row?.value ?? 0);
  }

  /** À-nouveaux : soldes des classes 1 à 5 (par tiers pour 401/411) et résultat en 131 ou 139. */
  private async openingEntry(tx: Tx, companyId: string, fyId: string, end: string, date: string, result: number): Promise<DomainEntry | null> {
    const rows = await tx.journalLine.groupBy({
      by: ["accountCode", "thirdPartyId"],
      where: { entry: { companyId, fiscalYearId: fyId, entryDate: { lte: new Date(end) } }, NOT: [{ accountCode: { startsWith: "6" } }, { accountCode: { startsWith: "7" } }, { accountCode: { startsWith: "8" } }, { accountCode: { startsWith: "9" } }] },
      _sum: { debit: true, credit: true },
    });
    const label = `À-nouveaux ${date.slice(0, 4)}`;
    const lines = rows
      .map((r) => ({ account: r.accountCode, thirdPartyId: r.thirdPartyId ?? undefined, v: Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0) }))
      .filter((r) => r.v !== 0)
      .map((r) => ({ account: r.account, ...(r.thirdPartyId ? { thirdPartyId: r.thirdPartyId } : {}), label, debit: Math.max(r.v, 0), credit: Math.max(-r.v, 0) }));
    if (result > 0) lines.push({ account: "131", label: `${label} : résultat bénéficiaire`, debit: 0, credit: result });
    if (result < 0) lines.push({ account: "139", label: `${label} : résultat déficitaire`, debit: -result, credit: 0 });
    if (lines.length < 2) return null;
    return { journal: "AN", date, pieceRef: `AN-${date.slice(0, 4)}`, label, lines };
  }
}
