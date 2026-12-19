import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth/auth.controller.ts";
import { SsoController } from "./auth/sso.controller.ts";
import { PrismaService } from "./common/prisma.service.ts";
import { TenantGuard } from "./common/tenant.ts";
import { ProductsController } from "./products/products.controller.ts";
import { SitesController } from "./sites/sites.controller.ts";
import { StockController } from "./stock/stock.controller.ts";
import { ReorderService } from "./stock/reorder.service.ts";
import { StockReportService } from "./stock/stock-report.service.ts";
import { StockService } from "./stock/stock.service.ts";
import { AccountingController } from "./accounting/accounting.controller.ts";
import { AccountingService } from "./accounting/accounting.service.ts";
import { ClosingService } from "./accounting/closing.service.ts";
import { ExpensesController } from "./expenses/expenses.controller.ts";
import { PartiesController } from "./parties/parties.controller.ts";
import { PurchasesController } from "./purchases/purchases.controller.ts";
import { PurchasesService } from "./purchases/purchases.service.ts";
import { ReportsController } from "./reports/reports.controller.ts";
import { SalesController } from "./sales/sales.controller.ts";
import { SalesService } from "./sales/sales.service.ts";
import { TreasuryController } from "./treasury/treasury.controller.ts";
import { PlatformController } from "./subscription/platform.controller.ts";
import { SubscriptionController } from "./subscription/subscription.controller.ts";
import { TeamController } from "./subscription/team.controller.ts";

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  throw new Error("JWT_SECRET manquant ou trop court (32 caractères minimum)");
}

@Module({
  imports: [JwtModule.register({ secret, signOptions: { expiresIn: "12h" } })],
  controllers: [
    AuthController, SsoController, SitesController, ProductsController, StockController, TreasuryController, PartiesController,
    SalesController, PurchasesController, ExpensesController, AccountingController, ReportsController,
    SubscriptionController, TeamController, PlatformController,
  ],
  providers: [PrismaService, StockService, StockReportService, ReorderService, AccountingService, ClosingService, SalesService, PurchasesService, { provide: APP_GUARD, useClass: TenantGuard }],
})
export class AppModule {}
