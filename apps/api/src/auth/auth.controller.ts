import { Body, ConflictException, Controller, Post, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Public } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";
import { createCompany } from "./bootstrap.ts";

const RegisterSchema = z.object({
  fullName: z.string().min(2),
  email: z.email(),
  password: z.string().min(8, "8 caractères minimum"),
  companyName: z.string().min(2),
  sector: z.enum(["FOOD_RETAIL", "GENERAL_RETAIL", "WAREHOUSE", "RESTAURANT", "PHARMACY", "CLINIC"]),
  fiscalRegime: z.enum(["ENTREPRENANT", "MICRO", "SIMPLIFIED", "NORMAL"]),
  locale: z.enum(["fr", "en", "ar"]).default("fr"),
  firstSiteName: z.string().min(2).default("Boutique principale"),
});

const LoginSchema = z.object({ email: z.email(), password: z.string().min(1) });

@Controller("auth")
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** Inscription : crée l'utilisateur, son entreprise, un premier site et le paramétrage comptable. */
  @Public()
  @Post("register")
  async register(@Body() body: unknown) {
    const input = parse(RegisterSchema, body);
    const email = input.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException("Un compte existe déjà avec cet e-mail");
    }
    const passwordHash = await bcrypt.hash(input.password, 12);

    const { user, company } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, passwordHash, fullName: input.fullName, locale: input.locale },
      });
      const company = await createCompany(tx, {
        name: input.companyName, sector: input.sector, fiscalRegime: input.fiscalRegime,
        locale: input.locale, firstSiteName: input.firstSiteName,
      });
      await tx.membership.create({ data: { companyId: company.id, userId: user.id, role: "OWNER" } });
      return { user, company };
    });

    return {
      token: await this.jwt.signAsync({ sub: user.id }),
      user: { id: user.id, fullName: user.fullName, email: user.email },
      company: { id: company.id, name: company.name },
    };
  }

  @Public()
  @Post("login")
  async login(@Body() body: unknown) {
    const input = parse(LoginSchema, body);
    const user = await this.prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
      include: { memberships: { include: { company: { select: { id: true, name: true } } } } },
    });
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException("E-mail ou mot de passe incorrect");
    }
    return {
      token: await this.jwt.signAsync({ sub: user.id }),
      user: { id: user.id, fullName: user.fullName, email: user.email },
      companies: user.memberships.map((m) => ({ id: m.company.id, name: m.company.name, role: m.role })),
    };
  }
}
