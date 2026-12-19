import { BadRequestException, Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { parse } from "../common/validation.ts";
import { ClosingService } from "./closing.service.ts";
import { RequiresFeature, Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { AccountingService } from "./accounting.service.ts";

const isoDate = (v: string | undefined, name: string) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BadRequestException(`Paramètre ${name} attendu au format AAAA-MM-JJ`);
  return v;
};

@Roles("OWNER", "ACCOUNTANT")
@Controller("accounting")
export class AccountingController {
  constructor(
    private readonly accounting: AccountingService,
    private readonly closing: ClosingService,
  ) {}

  @Get("trial-balance")
  trialBalance(@Tenant() t: TenantContext, @Query("from") from?: string, @Query("to") to?: string) {
    return this.accounting.trialBalance(t, isoDate(from, "from"), isoDate(to, "to"));
  }

  @Get("ledger")
  ledger(@Tenant() t: TenantContext, @Query("account") account?: string, @Query("from") from?: string, @Query("to") to?: string) {
    if (!account || !/^\d+$/.test(account)) throw new BadRequestException("Paramètre account attendu (ex. 411)");
    return this.accounting.ledger(t, account, isoDate(from, "from"), isoDate(to, "to"));
  }

  @RequiresFeature("advancedAccounting")
  @Get("periods")
  periods(@Tenant() t: TenantContext) {
    return this.closing.periods(t);
  }

  /** Clôture mensuelle : centralisation de la TVA puis verrouillage définitif du mois. */
  @Roles("OWNER", "ACCOUNTANT")
  @RequiresFeature("advancedAccounting")
  @Post("months/:month/close")
  closeMonth(@Tenant() t: TenantContext, @Param("month") month: string) {
    return this.closing.closeMonth(t, month);
  }

  /** Clôture annuelle : inventaire, verrouillage de l'exercice, à-nouveaux de l'exercice suivant. */
  @Roles("OWNER")
  @RequiresFeature("advancedAccounting")
  @Post("fiscal-years/:id/close")
  closeYear(@Tenant() t: TenantContext, @Param("id") id: string, @Body() body: unknown) {
    const req = parse(z.object({ closingStockValue: z.number().int().nonnegative().optional() }), body ?? {});
    return this.closing.closeYear(t, id, req);
  }

  @RequiresFeature("advancedAccounting")
  @Get("income-statement")
  incomeStatement(@Tenant() t: TenantContext, @Query("from") from?: string, @Query("to") to?: string) {
    return this.closing.incomeStatement(t, isoDate(from, "from"), isoDate(to, "to"));
  }

  @RequiresFeature("advancedAccounting")
  @Get("balance-sheet")
  balanceSheet(@Tenant() t: TenantContext, @Query("at") at?: string) {
    return this.closing.balanceSheet(t, isoDate(at, "at"));
  }
}
