import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post } from "@nestjs/common";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Roles, Tenant, type TenantContext } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";
import { assertLimit } from "./limits.ts";

const MemberSchema = z.object({
  fullName: z.string().min(2),
  email: z.email(),
  /** Mot de passe provisoire, obligatoire si la personne n'a pas encore de compte. */
  password: z.string().min(8, "8 caractères minimum").optional(),
  role: z.enum(["SITE_MANAGER", "STOREKEEPER", "CASHIER", "ACCOUNTANT"]),
  siteIds: z.array(z.uuid()).default([]),
});

/** Équipe de l'entreprise : le nombre de membres est limité par l'offre. */
@Roles("OWNER")
@Controller("team/members")
export class TeamController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Tenant() t: TenantContext) {
    const rows = await this.prisma.membership.findMany({
      where: { companyId: t.companyId },
      include: { user: { select: { fullName: true, email: true } }, sites: { include: { site: { select: { name: true } } } } },
      orderBy: { user: { fullName: "asc" } },
    });
    return rows.map((m) => ({
      id: m.id, role: m.role, fullName: m.user.fullName, email: m.user.email,
      sites: m.sites.map((s) => ({ id: s.siteId, name: s.site.name })),
    }));
  }

  @Post()
  async add(@Tenant() t: TenantContext, @Body() body: unknown) {
    const input = parse(MemberSchema, body);
    await assertLimit(this.prisma, t, "users");
    if (input.siteIds.length) {
      const n = await this.prisma.site.count({ where: { companyId: t.companyId, id: { in: input.siteIds } } });
      if (n !== input.siteIds.length) throw new BadRequestException("Site inconnu");
    }
    const email = input.email.toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      const exists = await this.prisma.membership.findUnique({ where: { companyId_userId: { companyId: t.companyId, userId: user.id } } });
      if (exists) throw new ConflictException("Cette personne fait déjà partie de l'équipe");
    } else {
      if (!input.password) throw new BadRequestException("Mot de passe provisoire requis pour un nouveau compte");
      user = await this.prisma.user.create({
        data: { email, fullName: input.fullName, passwordHash: await bcrypt.hash(input.password, 12) },
      });
    }
    const m = await this.prisma.membership.create({
      data: {
        companyId: t.companyId, userId: user.id, role: input.role,
        sites: { create: input.siteIds.map((siteId) => ({ siteId })) },
      },
    });
    await this.prisma.auditLog.create({
      data: { companyId: t.companyId, userId: t.userId, action: "team.add", entity: "Membership", entityId: m.id, details: { email, role: input.role } },
    });
    return { id: m.id, role: m.role, fullName: user.fullName, email };
  }

  @Delete(":id")
  async remove(@Tenant() t: TenantContext, @Param("id") id: string) {
    const m = await this.prisma.membership.findFirst({ where: { id, companyId: t.companyId } });
    if (!m) throw new NotFoundException("Membre introuvable");
    if (m.role === "OWNER") throw new BadRequestException("Le propriétaire ne peut pas être retiré");
    await this.prisma.$transaction([
      this.prisma.membershipSite.deleteMany({ where: { membershipId: id } }),
      this.prisma.membership.delete({ where: { id } }),
    ]);
    await this.prisma.auditLog.create({
      data: { companyId: t.companyId, userId: t.userId, action: "team.remove", entity: "Membership", entityId: id },
    });
    return { ok: true };
  }
}
