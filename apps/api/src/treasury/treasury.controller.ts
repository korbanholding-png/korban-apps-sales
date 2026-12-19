import { Body, Controller, Get, Post } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";

const TreasurySchema = z.object({
  kind: z.enum(["CASH", "BANK", "MOBILE_MONEY"]),
  name: z.string().min(2),
  operator: z.enum(["ORANGE", "MTN", "WAVE", "MOOV"]).optional(),
  siteId: z.uuid().optional(),
});

/** Racine SYSCOHADA par nature : 571 caisse, 521 banque locale, 55 monnaie électronique. */
const ROOT = { CASH: "571", BANK: "521", MOBILE_MONEY: "55" } as const;

@Controller("treasury-accounts")
export class TreasuryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Tenant() t: TenantContext) {
    return this.prisma.treasuryAccount.findMany({ where: { companyId: t.companyId, active: true }, orderBy: { accountCode: "asc" } });
  }

  /** Crée un compte de trésorerie et son sous-compte comptable (5711, 5712, 551, 552, 5211…). */
  @Roles("OWNER", "ACCOUNTANT")
  @Post()
  create(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(TreasurySchema, body);
    const root = ROOT[input.kind];
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.treasuryAccount.findMany({
        where: { companyId: t.companyId, accountCode: { startsWith: root } },
        select: { accountCode: true },
      });
      const used = new Set(existing.map((e) => e.accountCode));
      let n = 1;
      while (used.has(`${root}${n}`)) n++;
      const accountCode = `${root}${n}`;
      await tx.ledgerAccount.upsert({
        where: { companyId_code: { companyId: t.companyId, code: accountCode } },
        create: { companyId: t.companyId, code: accountCode, label: input.name, class: 5 },
        update: {},
      });
      return tx.treasuryAccount.create({ data: { ...input, companyId: t.companyId, accountCode } });
    });
  }
}
