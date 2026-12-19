import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth/auth.controller.ts";
import { PrismaService } from "./common/prisma.service.ts";
import { TenantGuard } from "./common/tenant.ts";
import { ProductsController } from "./products/products.controller.ts";
import { SitesController } from "./sites/sites.controller.ts";
import { StockController } from "./stock/stock.controller.ts";
import { StockService } from "./stock/stock.service.ts";

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  throw new Error("JWT_SECRET manquant ou trop court (32 caractères minimum)");
}

@Module({
  imports: [JwtModule.register({ secret, signOptions: { expiresIn: "12h" } })],
  controllers: [AuthController, SitesController, ProductsController, StockController],
  providers: [PrismaService, StockService, { provide: APP_GUARD, useClass: TenantGuard }],
})
export class AppModule {}
