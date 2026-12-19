import type { Xof } from "./money.ts";

/**
 * États financiers SYSCOHADA révisé (système normal) à partir des soldes des comptes.
 * Références des postes : modèle de l'Acte uniforme relatif au droit comptable (AUDCIF, 2017).
 * Montants en F CFA entiers.
 */

/** Solde d'un compte : débit − crédit (positif = débiteur). */
export type Balances = Record<string, Xof>;

const starts = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p));

/** Somme des soldes débiteurs (charges, actif) des comptes commençant par l'un des préfixes, sauf exclusions. */
function sumBy(balances: Balances, prefixes: readonly string[], exclude: readonly string[] = []) {
  let s = 0;
  for (const [code, b] of Object.entries(balances)) if (starts(code, prefixes) && !starts(code, exclude)) s += b;
  return s;
}

export interface StatementLine {
  ref: string;
  label: string;
  amount: Xof;
  /** Ligne de total ou de solde intermédiaire (XA, XB…). */
  total?: boolean;
  /** Sous-ligne de détail (charge ou produit) : signe déjà appliqué. */
  sign?: 1 | -1;
}

// Produits : crédit − débit ; charges : débit − crédit.
const prod = (b: Balances, p: readonly string[], ex: readonly string[] = []) => -sumBy(b, p, ex);
const chg = (b: Balances, p: readonly string[], ex: readonly string[] = []) => sumBy(b, p, ex);

/** Compte de résultat SYSCOHADA avec soldes intermédiaires de gestion (XA à XI). */
export function incomeStatement(b: Balances) {
  const TA = prod(b, ["701"]);
  const RA = chg(b, ["601"]);
  const RB = chg(b, ["6031"]);
  const XA = TA - RA - RB;
  const TB = prod(b, ["702", "703", "704"]);
  const TC = prod(b, ["705", "706"]);
  const TD = prod(b, ["707"]);
  const XB = TA + TB + TC + TD;
  const TE = prod(b, ["73"]);
  const TF = prod(b, ["72"]);
  const TG = prod(b, ["71"]);
  const TH = prod(b, ["75"]);
  const TI = prod(b, ["781"]);
  const RC = chg(b, ["602"]);
  const RD = chg(b, ["6032"]);
  const RE = chg(b, ["604", "605", "608"]);
  const RF = chg(b, ["6033"]);
  const RG = chg(b, ["61"]);
  const RH = chg(b, ["62", "63"]);
  const RI = chg(b, ["64"]);
  const RJ = chg(b, ["65"]);
  const XC = XB - TA + XA + TE + TF + TG + TH + TI - RC - RD - RE - RF - RG - RH - RI - RJ;
  const RK = chg(b, ["66"]);
  const XD = XC - RK;
  const TJ = prod(b, ["791", "798", "799"]);
  const RL = chg(b, ["681", "691"]);
  const XE = XD + TJ - RL;
  const TK = prod(b, ["77"]);
  const TL = prod(b, ["797"]);
  const TM = prod(b, ["787"]);
  const RM = chg(b, ["67"]);
  const RN = chg(b, ["697"]);
  const XF = TK + TL + TM - RM - RN;
  const XG = XE + XF;
  const TN = prod(b, ["82"]);
  const TO = prod(b, ["84", "86", "88"]);
  const RO = chg(b, ["81"]);
  const RP = chg(b, ["83", "85"]);
  const XH = TN + TO - RO - RP;
  const RQ = chg(b, ["87"]);
  const RS = chg(b, ["89"]);
  const XI = XG + XH - RQ - RS;

  const L = (ref: string, label: string, amount: number, sign?: 1 | -1): StatementLine => ({ ref, label, amount, ...(sign ? { sign } : {}) });
  const T = (ref: string, label: string, amount: number): StatementLine => ({ ref, label, amount, total: true });
  const lines: StatementLine[] = [
    L("TA", "Ventes de marchandises", TA, 1),
    L("RA", "Achats de marchandises", RA, -1),
    L("RB", "Variation de stocks de marchandises", RB, -1),
    T("XA", "MARGE COMMERCIALE", XA),
    L("TB", "Ventes de produits fabriqués", TB, 1),
    L("TC", "Travaux, services vendus", TC, 1),
    L("TD", "Produits accessoires", TD, 1),
    T("XB", "CHIFFRE D'AFFAIRES", XB),
    L("TE", "Production stockée (ou déstockage)", TE, 1),
    L("TF", "Production immobilisée", TF, 1),
    L("TG", "Subventions d'exploitation", TG, 1),
    L("TH", "Autres produits", TH, 1),
    L("TI", "Transferts de charges d'exploitation", TI, 1),
    L("RC", "Achats de matières premières et fournitures liées", RC, -1),
    L("RD", "Variation de stocks de matières premières", RD, -1),
    L("RE", "Autres achats", RE, -1),
    L("RF", "Variation de stocks d'autres approvisionnements", RF, -1),
    L("RG", "Transports", RG, -1),
    L("RH", "Services extérieurs", RH, -1),
    L("RI", "Impôts et taxes", RI, -1),
    L("RJ", "Autres charges", RJ, -1),
    T("XC", "VALEUR AJOUTÉE", XC),
    L("RK", "Charges de personnel", RK, -1),
    T("XD", "EXCÉDENT BRUT D'EXPLOITATION", XD),
    L("TJ", "Reprises d'amortissements, provisions et dépréciations", TJ, 1),
    L("RL", "Dotations aux amortissements, provisions et dépréciations", RL, -1),
    T("XE", "RÉSULTAT D'EXPLOITATION", XE),
    L("TK", "Revenus financiers et assimilés", TK, 1),
    L("TL", "Reprises de provisions et dépréciations financières", TL, 1),
    L("TM", "Transferts de charges financières", TM, 1),
    L("RM", "Frais financiers et charges assimilées", RM, -1),
    L("RN", "Dotations aux provisions et dépréciations financières", RN, -1),
    T("XF", "RÉSULTAT FINANCIER", XF),
    T("XG", "RÉSULTAT DES ACTIVITÉS ORDINAIRES", XG),
    L("TN", "Produits des cessions d'immobilisations", TN, 1),
    L("TO", "Autres produits HAO", TO, 1),
    L("RO", "Valeurs comptables des cessions d'immobilisations", RO, -1),
    L("RP", "Autres charges HAO", RP, -1),
    T("XH", "RÉSULTAT HORS ACTIVITÉS ORDINAIRES", XH),
    L("RQ", "Participation des travailleurs", RQ, -1),
    L("RS", "Impôts sur le résultat", RS, -1),
    T("XI", "RÉSULTAT NET", XI),
  ];
  // Contrôle : le résultat net est égal au solde de tous les comptes de gestion (classes 6, 7, 8).
  const check = -sumBy(b, ["6", "7", "8"]);
  return { lines, net: XI, unmapped: check - XI };
}

/** Résultat net = produits − charges des classes 6, 7 et 8. */
export function netResult(b: Balances): Xof {
  return -sumBy(b, ["6", "7", "8"]);
}

/**
 * Bilan SYSCOHADA. Les comptes de tiers (4x) et de trésorerie (5x) vont à l'actif s'ils sont débiteurs,
 * au passif s'ils sont créditeurs. Le résultat de l'exercice non encore affecté (classes 6 à 8) est
 * présenté en CJ.
 */
export function balanceSheet(b: Balances) {
  const deb = (p: readonly string[], ex: readonly string[] = []) => {
    let s = 0;
    for (const [c, v] of Object.entries(b)) if (starts(c, p) && !starts(c, ex) && v > 0) s += v;
    return s;
  };
  const cre = (p: readonly string[], ex: readonly string[] = []) => {
    let s = 0;
    for (const [c, v] of Object.entries(b)) if (starts(c, p) && !starts(c, ex) && v < 0) s -= v;
    return s;
  };
  const net = (gross: readonly string[], dep: readonly string[]) => sumBy(b, gross) + sumBy(b, dep);

  const AD = net(["21"], ["281", "291"]);
  const AI = net(["22", "23", "24"], ["282", "283", "284", "292", "293", "294"]);
  const AP = deb(["251", "252"]);
  const AQ = net(["26", "27"], ["296", "297"]);
  const AZ = AD + AI + AP + AQ;
  const BA = deb(["485", "488"]);
  const BB = net(["31", "32", "33", "34", "35", "36", "37", "38"], ["39"]);
  const BH = deb(["40"]); // avances versées et fournisseurs débiteurs
  const BI = deb(["41"]) + sumBy(b, ["491"]);
  const BJ = deb(["42", "43", "44", "45", "46", "47"], ["478"]);
  const BK = BA + BB + BH + BI + BJ;
  const BQ = deb(["50"]);
  const BR = deb(["51"]);
  const BS = deb(["52", "53", "54", "55", "56", "57", "58"]);
  const BT = BQ + BR + BS;
  const BU = deb(["478"]);
  const BZ = AZ + BK + BT + BU;

  const CA = -sumBy(b, ["101", "102", "103", "104"]);
  const CB = -sumBy(b, ["109"]);
  const CD = -sumBy(b, ["105"]);
  const CE = -sumBy(b, ["106"]);
  const CF = -sumBy(b, ["111", "112", "113"]);
  const CG = -sumBy(b, ["118"]);
  const CH = -sumBy(b, ["12"]);
  const CJ = -sumBy(b, ["13"]) + netResult(b);
  const CL = -sumBy(b, ["14"]);
  const CM = -sumBy(b, ["15"]);
  const CP = CA + CB + CD + CE + CF + CG + CH + CJ + CL + CM;
  const DA = -sumBy(b, ["16", "18"]);
  const DB = -sumBy(b, ["17"]);
  const DC = -sumBy(b, ["19"]);
  const DD = DA + DB + DC;
  const DF = CP + DD;
  const DH = cre(["481", "482", "484"]);
  const DI = cre(["41"]); // avances reçues et clients créditeurs
  const DJ = cre(["40"]);
  const DK = cre(["42", "43", "44"]);
  const DM = cre(["45", "46", "47"], ["479"]);
  const DN = -sumBy(b, ["499"]);
  const DP = DH + DI + DJ + DK + DM + DN;
  const DQ = cre(["565"]);
  const DR = cre(["52", "53", "54", "55", "56", "57", "58"], ["565"]);
  const DT = DQ + DR;
  const DV = cre(["479"]);
  const DZ = DF + DP + DT + DV;

  const L = (ref: string, label: string, amount: number): StatementLine => ({ ref, label, amount });
  const T = (ref: string, label: string, amount: number): StatementLine => ({ ref, label, amount, total: true });
  return {
    assets: [
      L("AD", "Immobilisations incorporelles", AD),
      L("AI", "Immobilisations corporelles", AI),
      L("AP", "Avances et acomptes versés sur immobilisations", AP),
      L("AQ", "Immobilisations financières", AQ),
      T("AZ", "TOTAL ACTIF IMMOBILISÉ", AZ),
      L("BA", "Actif circulant HAO", BA),
      L("BB", "Stocks et encours", BB),
      L("BH", "Fournisseurs, avances versées", BH),
      L("BI", "Clients", BI),
      L("BJ", "Autres créances", BJ),
      T("BK", "TOTAL ACTIF CIRCULANT", BK),
      L("BQ", "Titres de placement", BQ),
      L("BR", "Valeurs à encaisser", BR),
      L("BS", "Banques, chèques postaux, caisse et assimilés", BS),
      T("BT", "TOTAL TRÉSORERIE-ACTIF", BT),
      L("BU", "Écart de conversion-Actif", BU),
      T("BZ", "TOTAL GÉNÉRAL", BZ),
    ],
    liabilities: [
      L("CA", "Capital", CA),
      L("CB", "Apporteurs capital non appelé (−)", CB),
      L("CD", "Primes liées au capital social", CD),
      L("CE", "Écarts de réévaluation", CE),
      L("CF", "Réserves indisponibles", CF),
      L("CG", "Réserves libres", CG),
      L("CH", "Report à nouveau (+ ou −)", CH),
      L("CJ", "Résultat net de l'exercice (bénéfice + ou perte −)", CJ),
      L("CL", "Subventions d'investissement", CL),
      L("CM", "Provisions réglementées", CM),
      T("CP", "TOTAL CAPITAUX PROPRES ET RESSOURCES ASSIMILÉES", CP),
      L("DA", "Emprunts et dettes financières diverses", DA),
      L("DB", "Dettes de location-acquisition", DB),
      L("DC", "Provisions pour risques et charges", DC),
      T("DD", "TOTAL DETTES FINANCIÈRES ET RESSOURCES ASSIMILÉES", DD),
      T("DF", "TOTAL RESSOURCES STABLES", DF),
      L("DH", "Dettes circulantes HAO", DH),
      L("DI", "Clients, avances reçues", DI),
      L("DJ", "Fournisseurs d'exploitation", DJ),
      L("DK", "Dettes fiscales et sociales", DK),
      L("DM", "Autres dettes", DM),
      L("DN", "Provisions pour risques à court terme", DN),
      T("DP", "TOTAL PASSIF CIRCULANT", DP),
      L("DQ", "Banques, crédits d'escompte", DQ),
      L("DR", "Banques, établissements financiers et crédits de trésorerie", DR),
      T("DT", "TOTAL TRÉSORERIE-PASSIF", DT),
      L("DV", "Écart de conversion-Passif", DV),
      T("DZ", "TOTAL GÉNÉRAL", DZ),
    ],
    totalAssets: BZ,
    totalLiabilities: DZ,
    /** Écart actif − passif : 0 si tous les comptes sont classés (sinon comptes hors modèle à revoir). */
    gap: BZ - DZ,
  };
}
