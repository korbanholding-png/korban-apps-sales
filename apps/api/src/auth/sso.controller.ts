import { Body, Controller, ForbiddenException, HttpCode, NotFoundException, Post, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { limitReached, PLANS } from "@korban/domain";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Public } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";
import { createCompany } from "./bootstrap.ts";

/**
 * Connexion unique depuis une plateforme partenaire (planificationfinanciereci.com).
 *
 * La plateforme signe un jeton HS256 avec le secret partagé SSO_SHARED_SECRET :
 *   iss = SSO_ISSUER (par défaut « planificationfinanciereci »), aud = « korban »,
 *   jti unique, exp au plus 5 minutes après iat, sub = identifiant du client chez elle,
 *   email, name, company { id, name, sector?, fiscalRegime? }, role?, locale?,
 *   access? { plan, until } (droit d'accès au module décidé par la plateforme).
 * Sans secret configuré, la route n'existe pas.
 */
const Claims = z.object({
  sub: z.string().min(1).max(100),
  jti: z.string().min(8).max(100),
  exp: z.number().int(),
  iat: z.number().int(),
  email: z.email(),
  name: z.string().min(2).max(120),
  company: z.object({
    id: z.string().min(1).max(100),
    name: z.string().min(2).max(120),
    sector: z.enum(["FOOD_RETAIL", "GENERAL_RETAIL", "WAREHOUSE", "RESTAURANT", "PHARMACY", "CLINIC"]).default("GENERAL_RETAIL"),
    fiscalRegime: z.enum(["ENTREPRENANT", "MICRO", "SIMPLIFIED", "NORMAL"]).default("MICRO"),
  }),
  /** Rôle d'un membre invité ; le premier arrivé d'une entreprise en devient propriétaire. */
  role: z.enum(["OWNER", "SITE_MANAGER", "STOREKEEPER", "CASHIER", "ACCOUNTANT"]).optional(),
  locale: z.enum(["fr", "en", "ar"]).default("fr"),
  access: z.object({ plan: z.enum(["ESSENTIEL", "PRO", "ENTREPRISE"]), until: z.iso.datetime() }).optional(),
});

const MAX_LIFETIME_S = 5 * 60;

@Public()
@Controller("auth")
export class SsoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Post("sso")
  @HttpCode(200)
  async sso(@Body() body: unknown) {
    const secret = process.env.SSO_SHARED_SECRET;
    if (!secret || secret.length < 32) throw new NotFoundException();
    const issuer = process.env.SSO_ISSUER || "planificationfinanciereci";
    const { token } = parse(z.object({ token: z.string().min(20).max(8000) }), body);

    let raw: unknown;
    try {
      raw = await this.jwt.verifyAsync(token, { secret, algorithms: ["HS256"], issuer, audience: "korban" });
    } catch {
      throw new UnauthorizedException("Lien de connexion invalide ou expiré");
    }
    const c = parse(Claims, raw);
    if (c.exp - c.iat > MAX_LIFETIME_S) throw new UnauthorizedException("Jeton de connexion trop long");

    // Anti-rejeu : un jeton ne sert qu'une fois.
    await this.prisma.ssoNonce.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    try {
      await this.prisma.ssoNonce.create({ data: { jti: `${issuer}:${c.jti}`, expiresAt: new Date(c.exp * 1000) } });
    } catch {
      throw new UnauthorizedException("Ce lien de connexion a déjà été utilisé");
    }

    const userRef = `${issuer}:${c.sub}`;
    const companyRef = `${issuer}:${c.company.id}`;
    const email = c.email.toLowerCase();
    const access = c.access ? { plan: c.access.plan, until: new Date(c.access.until) } : undefined;

    const { user, company } = await this.prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { externalRef: userRef } });
      if (!user) {
        if (await tx.user.findUnique({ where: { email } })) {
          // Un compte Korban direct existe déjà avec cet e-mail : on ne le rattache pas sans son accord.
          throw new ForbiddenException("Un compte Korban existe déjà avec cet e-mail. Contactez le support pour le relier.");
        }
        user = await tx.user.create({
          data: {
            email, fullName: c.name, locale: c.locale, externalRef: userRef,
            // Mot de passe aléatoire : ce compte se connecte par la plateforme.
            passwordHash: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
          },
        });
      } else if (user.fullName !== c.name) {
        user = await tx.user.update({ where: { id: user.id }, data: { fullName: c.name } });
      }

      let company = await tx.company.findUnique({ where: { externalRef: companyRef } });
      let created = false;
      if (!company) {
        company = await createCompany(tx, {
          name: c.company.name, sector: c.company.sector, fiscalRegime: c.company.fiscalRegime,
          locale: c.locale, firstSiteName: "Boutique principale", externalRef: companyRef, access,
        });
        created = true;
      } else if (access) {
        company = await tx.company.update({
          where: { id: company.id },
          data: { plan: access.plan, subscriptionStatus: "ACTIVE", currentPeriodEnd: access.until },
        });
      }

      const member = await tx.membership.findUnique({ where: { companyId_userId: { companyId: company.id, userId: user.id } } });
      if (!member) {
        const role = created ? "OWNER" : c.role;
        if (!role) throw new ForbiddenException("Vous n'êtes pas membre de cette entreprise dans Korban");
        if (role === "OWNER" && !created) throw new ForbiddenException("L'entreprise a déjà un propriétaire dans Korban");
        const count = await tx.membership.count({ where: { companyId: company.id } });
        const max = limitReached(PLANS[company.plan], "users", count);
        if (max !== null) throw new ForbiddenException(`Votre offre est limitée à ${max} utilisateurs`);
        await tx.membership.create({ data: { companyId: company.id, userId: user.id, role } });
      }
      await tx.auditLog.create({
        data: { companyId: company.id, userId: user.id, action: "auth.sso", entity: "User", entityId: user.id, details: { issuer, created } },
      });
      return { user, company };
    });

    return {
      token: await this.jwt.signAsync({ sub: user.id }),
      user: { id: user.id, fullName: user.fullName, email: user.email },
      company: { id: company.id, name: company.name },
    };
  }
}
