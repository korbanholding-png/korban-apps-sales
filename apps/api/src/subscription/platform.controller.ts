import { Body, Controller, ForbiddenException, Get, Headers, NotFoundException, Param, Post } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { PLANS } from "@korban/domain";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Public } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";

const PaymentSchema = z.object({
  plan: z.enum(["ESSENTIEL", "PRO", "ENTREPRISE"]),
  months: z.number().int().min(1).max(24),
  /** Montant encaissé ; par défaut le prix de l'offre (12 mois = prix de 10). */
  amount: z.number().int().min(0).optional(),
  method: z.enum(["ORANGE_MONEY", "MTN_MONEY", "MOOV_MONEY", "WAVE", "VIREMENT", "ESPECES", "CARTE"]),
  reference: z.string().max(100).optional(),
});

/**
 * Espace éditeur (Korban) : enregistrer le paiement d'un client et prolonger
 * son abonnement. Protégé par la clé PLATFORM_ADMIN_KEY (en-tête X-Platform-Key) ;
 * sans clé configurée, ces routes n'existent pas.
 */
@Public()
@Controller("platform")
export class PlatformController {
  constructor(private readonly prisma: PrismaService) {}

  private check(key: string | undefined) {
    const expected = process.env.PLATFORM_ADMIN_KEY;
    if (!expected || expected.length < 32) throw new NotFoundException();
    const a = Buffer.from(key ?? "");
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ForbiddenException("Clé éditeur invalide");
  }

  @Get("companies")
  async companies(@Headers("x-platform-key") key: string | undefined) {
    this.check(key);
    const rows = await this.prisma.company.findMany({
      select: {
        id: true, name: true, sector: true, createdAt: true,
        plan: true, subscriptionStatus: true, trialEndsAt: true, currentPeriodEnd: true,
        _count: { select: { memberships: true, sites: true, products: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return toJson(rows);
  }

  @Post("companies/:id/payments")
  async pay(@Headers("x-platform-key") key: string | undefined, @Param("id") id: string, @Body() body: unknown) {
    this.check(key);
    const input = parse(PaymentSchema, body);
    const company = await this.prisma.company.findUnique({ where: { id } });
    if (!company) throw new NotFoundException("Entreprise introuvable");
    const now = new Date();
    // La nouvelle période commence à la fin de la période payée si elle court encore.
    const start = company.currentPeriodEnd && company.currentPeriodEnd > now ? company.currentPeriodEnd : now;
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + input.months);
    const price = PLANS[input.plan].monthlyPrice;
    const amount = input.amount ?? (input.months >= 12 ? price * 10 * (input.months / 12) : price * input.months);

    const [payment] = await this.prisma.$transaction([
      this.prisma.subscriptionPayment.create({
        data: {
          companyId: id, plan: input.plan, months: input.months, amount: BigInt(Math.round(amount)),
          method: input.method, reference: input.reference, periodStart: start, periodEnd: end,
        },
      }),
      this.prisma.company.update({
        where: { id },
        data: { plan: input.plan, subscriptionStatus: "ACTIVE", currentPeriodEnd: end },
      }),
      this.prisma.auditLog.create({
        data: { companyId: id, action: "subscription.payment", entity: "Company", entityId: id, details: { ...input, amount } },
      }),
    ]);
    return toJson(payment);
  }
}
