import { BadRequestException, Controller, Get, Query } from "@nestjs/common";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { AccountingService } from "./accounting.service.ts";

const isoDate = (v: string | undefined, name: string) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BadRequestException(`Paramètre ${name} attendu au format AAAA-MM-JJ`);
  return v;
};

@Roles("OWNER", "ACCOUNTANT")
@Controller("accounting")
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get("trial-balance")
  trialBalance(@Tenant() t: TenantContext, @Query("from") from?: string, @Query("to") to?: string) {
    return this.accounting.trialBalance(t, isoDate(from, "from"), isoDate(to, "to"));
  }

  @Get("ledger")
  ledger(@Tenant() t: TenantContext, @Query("account") account?: string, @Query("from") from?: string, @Query("to") to?: string) {
    if (!account || !/^\d+$/.test(account)) throw new BadRequestException("Paramètre account attendu (ex. 411)");
    return this.accounting.ledger(t, account, isoDate(from, "from"), isoDate(to, "to"));
  }
}
