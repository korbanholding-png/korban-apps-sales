import { BadRequestException, Body, Controller, Get, Post } from "@nestjs/common";
import { annualPrice, canWrite, daysLeft, GRACE_DAYS, PLANS, TRIAL_DAYS, type PlanCode } from "@korban/domain";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { AllowExpired, Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse, toJson } from "../common/validation.ts";
import { usage } from "./limits.ts";

const PlanSchema = z.object({ plan: z.enum(["ESSENTIEL", "PRO", "ENTREPRISE"]) });

const catalog = () =>
  Object.values(PLANS).map((p) => ({ ...p, annualPrice: annualPrice(p) }));

@Controller("subscription")
export class SubscriptionController {
  constructor(private readonly prisma: PrismaService) {}

  /** État de l'abonnement, usage et catalogue des offres. */
  @Get()
  async get(@Tenant() t: TenantContext) {
    const c = await this.prisma.company.findUniqueOrThrow({
      where: { id: t.companyId },
      select: {
        plan: true, subscriptionStatus: true, trialEndsAt: true, currentPeriodEnd: true,
        subscriptionPayments: { orderBy: { createdAt: "desc" }, take: 12 },
      },
    });
    const now = new Date();
    const sub = { status: c.subscriptionStatus, trialEndsAt: c.trialEndsAt, currentPeriodEnd: c.currentPeriodEnd };
    return toJson({
      plan: c.plan,
      status: c.subscriptionStatus,
      trialEndsAt: c.trialEndsAt,
      trialDaysLeft: c.subscriptionStatus === "TRIALING" ? daysLeft(c.trialEndsAt, now) : null,
      currentPeriodEnd: c.currentPeriodEnd,
      periodDaysLeft: c.subscriptionStatus === "TRIALING" ? null : daysLeft(c.currentPeriodEnd, now),
      canWrite: canWrite(sub, now),
      graceDays: GRACE_DAYS,
      trialDays: TRIAL_DAYS,
      usage: await usage(this.prisma, t.companyId),
      limits: PLANS[c.plan].limits,
      plans: catalog(),
      payments: c.subscriptionPayments,
    });
  }

  /**
   * Choix de l'offre par le propriétaire. Refusé si l'usage dépasse les limites
   * de la nouvelle offre. Le prochain paiement se fera au prix de cette offre.
   */
  @Roles("OWNER")
  @AllowExpired()
  @Post("plan")
  async choose(@Tenant() t: TenantContext, @Body() body: unknown) {
    const { plan } = parse(PlanSchema, body);
    const target = PLANS[plan as PlanCode];
    const u = await usage(this.prisma, t.companyId);
    const over = (Object.keys(u) as Array<keyof typeof u>).filter((k) => {
      const max = target.limits[k];
      return max !== null && u[k] > max;
    });
    if (over.length) {
      throw new BadRequestException({
        code: "PLAN_TOO_SMALL",
        over,
        message: `L'offre ${plan} ne suffit pas : vous dépassez ses limites (${over.join(", ")}). Désactivez des éléments ou choisissez une offre supérieure.`,
      });
    }
    await this.prisma.company.update({ where: { id: t.companyId }, data: { plan } });
    await this.prisma.auditLog.create({
      data: { companyId: t.companyId, userId: t.userId, action: "subscription.plan", entity: "Company", entityId: t.companyId, details: { from: t.plan.code, to: plan } },
    });
    return this.get({ ...t, plan: target });
  }
}
