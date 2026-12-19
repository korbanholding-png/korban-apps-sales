import {
  createParamDecorator,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import type { Role } from "../generated/prisma/enums.ts";
import { PrismaService } from "./prisma.service.ts";

export interface TenantContext {
  userId: string;
  companyId: string;
  role: Role;
  /** Sites autorisés ; null = tous. */
  siteIds: string[] | null;
}

export const PUBLIC_ROUTE = "publicRoute";
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
export const ROLES = "roles";
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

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
      include: { sites: true },
    });
    if (!membership) throw new ForbiddenException("Accès refusé à cette entreprise");

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (allowed && !allowed.includes(membership.role)) {
      throw new ForbiddenException("Votre rôle ne permet pas cette action");
    }

    const tenant: TenantContext = {
      userId,
      companyId,
      role: membership.role,
      siteIds: membership.sites.length ? membership.sites.map((s) => s.siteId) : null,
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
