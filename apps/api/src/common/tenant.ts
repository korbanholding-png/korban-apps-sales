import {
  createParamDecorator,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { canWrite, hasFeature, PLANS, type Feature, type Plan } from "@korban/domain";
import type { Role } from "../generated/prisma/enums.ts";
import { PrismaService } from "./prisma.service.ts";

export interface TenantContext {
  userId: string;
  companyId: string;
  role: Role;
  /** Sites autorisés ; null = tous. */
  siteIds: string[] | null;
  /** Offre souscrite par l'entreprise. */
  plan: Plan;
}

export const PUBLIC_ROUTE = "publicRoute";
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
export const ROLES = "roles";
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
/** Route utilisable même quand l'abonnement a expiré (choix de l'offre, paiement). */
export const ALLOW_EXPIRED = "allowExpired";
export const AllowExpired = () => SetMetadata(ALLOW_EXPIRED, true);
/** Route réservée aux offres qui incluent cette fonction. */
export const FEATURE = "feature";
export const RequiresFeature = (f: Feature) => SetMetadata(FEATURE, f);

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const Tenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext =>
    ctx.switchToHttp().getRequest().tenant,
);

/**
 * Vérifie le jeton, puis l'appartenance de l'utilisateur à l'entreprise
 * demandée (en-tête X-Company-Id) et son rôle. Toute requête métier passe par ici.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException("Connexion requise");
    let userId: string;
    try {
      userId = (await this.jwt.verifyAsync<{ sub: string }>(token)).sub;
    } catch {
      throw new UnauthorizedException("Session expirée ou invalide");
    }

    const companyId: string | undefined = req.headers["x-company-id"];
    if (!companyId) throw new ForbiddenException("En-tête X-Company-Id manquant");
    const membership = await this.prisma.membership.findUnique({
      where: { companyId_userId: { companyId, userId } },
      include: {
        sites: true,
        company: { select: { plan: true, subscriptionStatus: true, trialEndsAt: true, currentPeriodEnd: true } },
      },
    });
    if (!membership) throw new ForbiddenException("Accès refusé à cette entreprise");

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (allowed && !allowed.includes(membership.role)) {
      throw new ForbiddenException("Votre rôle ne permet pas cette action");
    }

    const plan = PLANS[membership.company.plan];
    const sub = {
      status: membership.company.subscriptionStatus,
      trialEndsAt: membership.company.trialEndsAt,
      currentPeriodEnd: membership.company.currentPeriodEnd,
    };
    if (
      !READ_METHODS.has(req.method) &&
      !canWrite(sub, new Date()) &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_EXPIRED, targets)
    ) {
      throw new HttpException(
        {
          statusCode: HttpStatus.PAYMENT_REQUIRED,
          code: "SUBSCRIPTION_EXPIRED",
          message: "Votre abonnement a expiré : vos données restent consultables, renouvelez-le pour continuer à saisir.",
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    const feature = this.reflector.getAllAndOverride<Feature | undefined>(FEATURE, targets);
    if (feature && !hasFeature(plan, feature)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "PLAN_FEATURE",
        message: `Cette fonction n'est pas incluse dans l'offre ${plan.code}. Passez à l'offre Pro pour l'utiliser.`,
      });
    }

    const tenant: TenantContext = {
      userId,
      companyId,
      role: membership.role,
      siteIds: membership.sites.length ? membership.sites.map((s) => s.siteId) : null,
      plan,
    };
    req.tenant = tenant;
    return true;
  }
}

export function assertSiteAccess(tenant: TenantContext, siteId: string): void {
  if (tenant.siteIds && !tenant.siteIds.includes(siteId)) {
    throw new ForbiddenException("Accès refusé à ce site");
  }
}
