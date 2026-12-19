import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Query } from "@nestjs/common";
import { expenseEntry, roundXof } from "@korban/domain";
import { z } from "zod";
import { AccountingService } from "../accounting/accounting.service.ts";
import { PrismaService } from "../common/prisma.service.ts";
import { nextNumber } from "../common/sequences.ts";
import { assertSiteAccess, Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";

const ExpenseSchema = z.object({
  categoryId: z.uuid(),
  label: z.string().min(2),
  /** Montant hors taxe ; pour une entreprise non assujettie, montant payé (TVA comprise). */
  amountHt: z.number().int().positive(),
  vat: z.number().int().nonnegative().optional(),
  date: z.iso.date().optional(),
  siteId: z.uuid().optional(),
  supplierId: z.uuid().optional(),
  /** Absent : charge à payer, portée au crédit du 401. */
  treasuryAccountId: z.uuid().optional(),
  receiptUrl: z.url().optional(),
});

const CategorySchema = z.object({
  name: z.string().min(2),
  accountCode: z.string().regex(/^6\d{1,7}$/, "Compte de classe 6 attendu (ex. 622)"),
  vatRateBp: z.number().int().min(0).max(10000).default(0),
});

const RecurringSchema = z.object({
  categoryId: z.uuid(),
  label: z.string().min(2),
  amountHt: z.number().int().positive(),
  vat: z.number().int().nonnegative().default(0),
  dayOfMonth: z.number().int().min(1).max(28),
});

const today = () => new Date().toISOString().slice(0, 10);

@Controller()
export class ExpensesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounting: AccountingService,
  ) {}

  @Get("expense-categories")
  categories(@Tenant() t: TenantContext) {
    return this.prisma.expenseCategory.findMany({ where: { companyId: t.companyId }, orderBy: { name: "asc" } });
  }

  @Roles("OWNER", "SITE_MANAGER", "ACCOUNTANT")
  @Post("expense-categories")
  async createCategory(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(CategorySchema, body);
    const account = await this.prisma.ledgerAccount.findFirst({ where: { companyId: t.companyId, code: input.accountCode } });
    if (!account) {
      await this.prisma.ledgerAccount.create({ data: { companyId: t.companyId, code: input.accountCode, label: input.name, class: 6 } });
    }
    return this.prisma.expenseCategory.create({ data: { companyId: t.companyId, ...input } });
  }

  /**
   * Saisie d'une charge (loyer, électricité, salaires, transport…) et son écriture :
   * D 6xx (+ 4454 si TVA récupérable) / C trésorerie ou 401.
   */
  @Roles("OWNER", "SITE_MANAGER", "ACCOUNTANT")
  @Post("expenses")
  async create(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(ExpenseSchema, body);
    if (input.siteId) assertSiteAccess(t, input.siteId);
    const date = input.date ?? today();
    const expense = await this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUniqueOrThrow({ where: { id: t.companyId } });
      const category = await tx.expenseCategory.findFirst({ where: { id: input.categoryId, companyId: t.companyId } });
      if (!category) throw new NotFoundException("Catégorie de charge introuvable");
      const treasury = input.treasuryAccountId
        ? await tx.treasuryAccount.findFirst({ where: { id: input.treasuryAccountId, companyId: t.companyId, active: true } })
        : null;
      if (input.treasuryAccountId && !treasury) throw new NotFoundException("Compte de trésorerie introuvable");
      if (input.supplierId && !(await tx.supplier.findFirst({ where: { id: input.supplierId, companyId: t.companyId } }))) {
        throw new NotFoundException("Fournisseur introuvable");
      }
      if (!treasury && !input.supplierId) {
        throw new BadRequestException("Une charge non payée doit indiquer le fournisseur (compte 401)");
      }
      // TVA déductible seulement pour une entreprise assujettie ; sinon elle fait partie du coût.
      const vatInput = input.vat ?? roundXof((input.amountHt * category.vatRateBp) / 10000);
      const amountHt = company.vatSubject ? input.amountHt : input.amountHt + (input.vat ?? 0);
      const vat = company.vatSubject ? vatInput : 0;
      const year = date.slice(0, 4);
      const pieceRef = `CH-${year}-${String(await nextNumber(tx, t.companyId, `EXPENSE-${year}`)).padStart(6, "0")}`;

      const created = await tx.expense.create({
        data: {
          companyId: t.companyId, siteId: input.siteId ?? null, categoryId: category.id, supplierId: input.supplierId ?? null,
          treasuryAccountId: treasury?.id ?? null, label: `${pieceRef} ${input.label}`, amountHt: BigInt(amountHt), vat: BigInt(vat),
          spentOn: new Date(`${date}T00:00:00Z`), receiptUrl: input.receiptUrl ?? null, createdById: t.userId,
        },
      });
      await this.accounting.post(tx, t, expenseEntry({
        date, pieceRef, expenseAccount: category.accountCode, amountHt, vat,
        creditAccount: treasury?.accountCode ?? "401", supplierId: input.supplierId, label: input.label,
      }), { type: "EXPENSE", id: created.id });
      return created;
    });
    return toJson(expense);
  }

  @Get("expenses")
  async list(@Tenant() t: TenantContext, @Query("from") from?: string, @Query("to") to?: string) {
    const spentOn = {
      ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}),
      ...(to ? { lte: new Date(`${to}T00:00:00Z`) } : {}),
    };
    const rows = await this.prisma.expense.findMany({
      where: { companyId: t.companyId, ...(from || to ? { spentOn } : {}) },
      include: { category: { select: { name: true, accountCode: true } } },
      orderBy: { spentOn: "desc" },
      take: 500,
    });
    return toJson(rows);
  }

  /** Charge mensuelle programmée (loyer, abonnement…), proposée chaque mois à la saisie. */
  @Roles("OWNER", "SITE_MANAGER", "ACCOUNTANT")
  @Post("recurring-expenses")
  async createRecurring(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(RecurringSchema, body);
    const category = await this.prisma.expenseCategory.findFirst({ where: { id: input.categoryId, companyId: t.companyId } });
    if (!category) throw new NotFoundException("Catégorie de charge introuvable");
    return toJson(await this.prisma.recurringExpense.create({
      data: { ...input, amountHt: BigInt(input.amountHt), vat: BigInt(input.vat) },
    }));
  }

  @Get("recurring-expenses")
  async listRecurring(@Tenant() t: TenantContext) {
    return toJson(await this.prisma.recurringExpense.findMany({
      where: { active: true, category: { companyId: t.companyId } },
      include: { category: { select: { name: true } } },
    }));
  }
}
