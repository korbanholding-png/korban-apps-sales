import type { Locale } from "./i18n";

/**
 * Unités de stock et conditionnements courants. La valeur enregistrée est le nom français ;
 * l'utilisateur peut aussi saisir une unité qui n'est pas dans la liste (« régime », « tas »…).
 */
export const UNITS: Array<{ fr: string; en: string; ar: string; group: "count" | "weight" | "volume" | "length" | "pack" }> = [
  { fr: "pièce", en: "piece", ar: "قطعة", group: "count" },
  { fr: "kg", en: "kg", ar: "كغ", group: "weight" },
  { fr: "g", en: "g", ar: "غ", group: "weight" },
  { fr: "tonne", en: "tonne", ar: "طن", group: "weight" },
  { fr: "litre", en: "litre", ar: "لتر", group: "volume" },
  { fr: "cl", en: "cl", ar: "سل", group: "volume" },
  { fr: "ml", en: "ml", ar: "مل", group: "volume" },
  { fr: "mètre", en: "metre", ar: "متر", group: "length" },
  { fr: "gobelet", en: "cup", ar: "كوب", group: "count" },
  { fr: "sachet", en: "sachet", ar: "كيس صغير", group: "pack" },
  { fr: "pot", en: "jar", ar: "برطمان", group: "pack" },
  { fr: "boîte", en: "box", ar: "علبة", group: "pack" },
  { fr: "bouteille", en: "bottle", ar: "قارورة", group: "pack" },
  { fr: "flacon", en: "vial", ar: "قنينة", group: "pack" },
  { fr: "canette", en: "can", ar: "علبة معدنية", group: "pack" },
  { fr: "tube", en: "tube", ar: "أنبوب", group: "pack" },
  { fr: "plaquette", en: "blister", ar: "شريط", group: "pack" },
  { fr: "comprimé", en: "tablet", ar: "قرص", group: "count" },
  { fr: "ampoule", en: "ampoule", ar: "أمبولة", group: "count" },
  { fr: "paquet", en: "pack", ar: "رزمة", group: "pack" },
  { fr: "carton", en: "carton", ar: "كرتونة", group: "pack" },
  { fr: "sac", en: "bag", ar: "كيس", group: "pack" },
  { fr: "bidon", en: "jerrycan", ar: "جالون", group: "pack" },
  { fr: "seau", en: "bucket", ar: "دلو", group: "pack" },
  { fr: "fût", en: "drum", ar: "برميل", group: "pack" },
  { fr: "casier", en: "crate", ar: "صندوق", group: "pack" },
  { fr: "douzaine", en: "dozen", ar: "دزينة", group: "count" },
  { fr: "rouleau", en: "roll", ar: "لفة", group: "pack" },
  { fr: "paire", en: "pair", ar: "زوج", group: "count" },
  { fr: "lot", en: "set", ar: "مجموعة", group: "pack" },
  { fr: "palette", en: "pallet", ar: "منصة", group: "pack" },
  { fr: "régime", en: "bunch", ar: "عنقود", group: "count" },
  { fr: "tas", en: "heap", ar: "كومة", group: "count" },
];

export function unitLabel(unit: string, locale: Locale) {
  const u = UNITS.find((x) => x.fr.toLocaleLowerCase("fr") === unit.toLocaleLowerCase("fr"));
  return u ? u[locale] : unit;
}

export interface Pack {
  id?: string;
  unit: string;
  factor: number | string;
  barcode?: string | null;
  purchasePrice?: number | null;
  salePrice?: number | null;
}

export interface PackedProduct {
  baseUnit: string;
  salePrice: number;
  purchasePrice: number;
  units?: Pack[];
}

/** Unité de stock puis conditionnements, chacun avec ses prix (propres, ou prix unitaire × contenance). */
export function packsOf(p: PackedProduct) {
  return [
    { unit: p.baseUnit, factor: 1, salePrice: p.salePrice, purchasePrice: p.purchasePrice },
    ...(p.units ?? []).map((u) => {
      const factor = Number(u.factor);
      return {
        unit: u.unit, factor,
        salePrice: u.salePrice ?? Math.round(p.salePrice * factor),
        purchasePrice: u.purchasePrice ?? Math.round(p.purchasePrice * factor),
      };
    }),
  ];
}
