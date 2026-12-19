import { TRIAL_DAYS, TRIAL_PLAN } from "@korban/domain";
import type { Prisma } from "../generated/prisma/client.ts";
import type { FiscalRegime, Locale, PlanCode, Sector } from "../generated/prisma/enums.ts";

/**
 * Paramétrage initial d'une entreprise : plan comptable de base, caisse principale,
 * catégories de charges avec leur compte SYSCOHADA par défaut, exercice civil en cours.
 * Les comptes restent modifiables par le rôle Comptable ; liste à faire valider par un expert-comptable.
 */
export const BASE_LEDGER: Array<[code: string, label: string]> = [
  ["101", "Capital social"],
  ["121", "Report à nouveau créditeur"],
  ["129", "Report à nouveau débiteur"],
  ["131", "Résultat net : bénéfice"],
  ["139", "Résultat net : perte"],
  ["311", "Marchandises"],
  ["401", "Fournisseurs"],
  ["411", "Clients"],
  ["422", "Personnel, rémunérations dues"],
  ["431", "Sécurité sociale"],
  ["4426", "État, droits de douane"],
  ["4431", "État, TVA facturée sur ventes"],
  ["4432", "État, TVA facturée sur prestations de services"],
  ["4441", "État, TVA due"],
  ["4449", "État, crédit de TVA à reporter"],
  ["4452", "État, TVA récupérable sur achats"],
  ["4453", "État, TVA récupérable sur transport"],
  ["4454", "État, TVA récupérable sur services extérieurs"],
  ["447", "État, impôts retenus à la source"],
  ["521", "Banques locales"],
  ["5711", "Caisse principale"],
  ["585", "Virements de fonds"],
  ["601", "Achats de marchandises"],
  ["6015", "Frais sur achats"],
  ["6019", "Rabais, remises et ristournes obtenus"],
  ["6031", "Variation des stocks de marchandises"],
  ["6051", "Fournitures non stockables, eau"],
  ["6052", "Fournitures non stockables, électricité"],
  ["6055", "Fournitures de bureau"],
  ["618", "Autres frais de transport"],
  ["622", "Locations et charges locatives"],
  ["624", "Entretien, réparations et maintenance"],
  ["627", "Publicité, publications, relations publiques"],
  ["628", "Frais de télécommunications"],
  ["631", "Frais bancaires"],
  ["6317", "Frais sur instruments de monnaie électronique"],
  ["641", "Impôts et taxes directs"],
  ["661", "Rémunérations directes versées au personnel national"],
  ["664", "Charges sociales"],
  ["701", "Ventes de marchandises"],
  ["7019", "Rabais, remises et ristournes accordés"],
  ["702", "Ventes de produits finis"],
  ["706", "Services vendus"],
  ["891", "Impôts sur les bénéfices de l'exercice"],
];

export const BASE_EXPENSE_CATEGORIES: Array<[name: string, account: string, vatBp: number]> = [
  ["Loyer", "622", 0],
  ["Électricité", "6052", 1800],
  ["Eau", "6051", 1800],
  ["Téléphone et internet", "628", 1800],
  ["Transport", "618", 0],
  ["Entretien et réparations", "624", 1800],
  ["Fournitures de bureau", "6055", 1800],
  ["Publicité", "627", 1800],
  ["Salaires", "661", 0],
  ["Frais bancaires", "631", 0],
  ["Frais Mobile Money", "6317", 0],
  ["Impôts et taxes", "641", 0],
];


export interface NewCompany {
  name: string;
  sector: Sector;
  fiscalRegime: FiscalRegime;
  locale: Locale;
  firstSiteName: string;
  externalRef?: string;
  /** Accès accordé par une plateforme partenaire ; sinon essai gratuit. */
  access?: { plan: PlanCode; until: Date };
}

/** Crée une entreprise prête à l'emploi : site, caisse, plan comptable, catégories de charges, exercice. */
export async function createCompany(tx: Prisma.TransactionClient, input: NewCompany) {
  const year = new Date().getUTCFullYear();
  const company = await tx.company.create({
    data: {
      name: input.name,
      sector: input.sector,
      fiscalRegime: input.fiscalRegime,
      defaultLocale: input.locale,
      externalRef: input.externalRef,
      // Les microentreprises et l'entreprenant ne collectent pas la TVA.
      vatSubject: input.fiscalRegime === "SIMPLIFIED" || input.fiscalRegime === "NORMAL",
      accountingSystem: input.fiscalRegime === "ENTREPRENANT" ? "SMT" : "NORMAL",
      ...(input.access
        ? { plan: input.access.plan, subscriptionStatus: "ACTIVE" as const, currentPeriodEnd: input.access.until }
        : { plan: TRIAL_PLAN, subscriptionStatus: "TRIALING" as const, trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000) }),
    },
  });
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
  return company;
}
