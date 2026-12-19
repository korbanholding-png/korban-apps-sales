import { Body, ConflictException, Controller, Post, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import bcrypt from "bcryptjs";
import { TRIAL_DAYS, TRIAL_PLAN } from "@korban/domain";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service.ts";
import { Public } from "../common/tenant.ts";
import { parse } from "../common/validation.ts";
import { BASE_EXPENSE_CATEGORIES, BASE_LEDGER } from "./bootstrap.ts";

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
    const year = new Date().getUTCFullYear();

    const { user, company } = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, passwordHash, fullName: input.fullName, locale: input.locale },
      });
      const company = await tx.company.create({
        data: {
          name: input.companyName,
          sector: input.sector,
          fiscalRegime: input.fiscalRegime,
          defaultLocale: input.locale,
          // Les microentreprises et l'entreprenant ne collectent pas la TVA.
          vatSubject: input.fiscalRegime === "SIMPLIFIED" || input.fiscalRegime === "NORMAL",
          accountingSystem: input.fiscalRegime === "ENTREPRENANT" ? "SMT" : "NORMAL",
          plan: TRIAL_PLAN,
          subscriptionStatus: "TRIALING",
          trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
        },
      });
      await tx.membership.create({ data: { companyId: company.id, userId: user.id, role: "OWNER" } });
      const site = await tx.site.create({
        data: {
          companyId: company.id,
          name: input.firstSiteName,
          type: input.sector === "PHARMACY" ? "PHARMACY" : input.sector === "WAREHOUSE" ? "WAREHOUSE" : "STORE",
        },
      });
      await tx.treasuryAccount.create({
        data: { companyId: company.id, siteId: site.id, kind: "CASH", name: `Caisse ${site.name}`, accountCode: "5711" },
      });
      await tx.ledgerAccount.createMany({
        data: BASE_LEDGER.map(([code, label]) => ({
          companyId: company.id, code, label, class: Number(code[0]), isSystem: true,
        })),
      });
      await tx.expenseCategory.createMany({
        data: BASE_EXPENSE_CATEGORIES.map(([name, accountCode, vatRateBp]) => ({
          companyId: company.id, name, accountCode, vatRateBp,
        })),
      });
      await tx.fiscalYear.create({
        data: {
          companyId: company.id,
          startsOn: new Date(Date.UTC(year, 0, 1)),
          endsOn: new Date(Date.UTC(year, 11, 31)),
          lockedMonths: [],
        },
      });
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
