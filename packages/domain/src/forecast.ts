/**
 * Prévision de réapprovisionnement à partir des ventes passées.
 * Méthode volontairement simple et explicable au commerçant :
 * - consommation moyenne par jour, pondérée vers la période récente (les ventes récentes comptent double) ;
 * - stock de sécurité = max(jours de sécurité × moyenne, 1,65 × écart type × √délai), soit ~95 % de service ;
 * - point de commande = moyenne × délai fournisseur + stock de sécurité ;
 * - quantité à commander = besoin jusqu'à la prochaine commande (délai + couverture) + sécurité − stock − en commande,
 *   arrondie au conditionnement d'achat supérieur (carton, sac…).
 */
export interface ForecastInput {
  /** Quantités vendues par jour, du plus ancien au plus récent (unités de stock). */
  dailySales: number[];
  onHand: number;
  /** Quantité déjà commandée et pas encore reçue. */
  onOrder: number;
  leadTimeDays: number;
  /** Jours de ventes à couvrir après la livraison. */
  coverDays: number;
  safetyDays: number;
  /** Contenance du conditionnement d'achat (1 si achat à l'unité). */
  packFactor?: number;
}

export type ForecastStatus = "STOCKOUT" | "ORDER" | "WATCH" | "OK" | "DORMANT" | "NO_DATA";

export interface Forecast {
  avgDaily: number;
  safetyStock: number;
  reorderPoint: number;
  /** Jours avant rupture au rythme actuel (null si aucune vente). */
  daysLeft: number | null;
  status: ForecastStatus;
  /** Quantité suggérée en unités de stock (multiple du conditionnement). */
  suggested: number;
  /** Même quantité en conditionnements. */
  suggestedPacks: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function forecastReorder(i: ForecastInput): Forecast {
  const days = i.dailySales.length;
  const total = i.dailySales.reduce((s, q) => s + q, 0);
  const pack = i.packFactor && i.packFactor > 0 ? i.packFactor : 1;
  if (days === 0 || total === 0) {
    return { avgDaily: 0, safetyStock: 0, reorderPoint: 0, daysLeft: null, status: i.onHand > 0 ? "DORMANT" : "NO_DATA", suggested: 0, suggestedPacks: 0 };
  }
  const half = Math.floor(days / 2);
  const older = i.dailySales.slice(0, half);
  const recent = i.dailySales.slice(half);
  const mean = (a: number[]) => (a.length ? a.reduce((s, q) => s + q, 0) / a.length : 0);
  const avgDaily = older.length ? (mean(older) + 2 * mean(recent)) / 3 : mean(recent);
  const m = total / days;
  const sigma = Math.sqrt(i.dailySales.reduce((s, q) => s + (q - m) ** 2, 0) / days);
  const L = Math.max(0, i.leadTimeDays);
  const safetyStock = Math.max(i.safetyDays * avgDaily, 1.65 * sigma * Math.sqrt(Math.max(L, 1)));
  const reorderPoint = avgDaily * L + safetyStock;
  const position = i.onHand + i.onOrder;
  const target = avgDaily * (L + i.coverDays) + safetyStock;
  const need = Math.max(0, target - position);
  const suggestedPacks = need > 0 ? Math.ceil(r3(need / pack)) : 0;
  const daysLeft = avgDaily > 0 ? Math.max(0, i.onHand) / avgDaily : null;
  let status: ForecastStatus = "OK";
  if (i.onHand <= 0) status = "STOCKOUT";
  else if (position <= reorderPoint) status = "ORDER";
  else if (daysLeft !== null && daysLeft <= L + i.safetyDays + 7) status = "WATCH";
  return {
    avgDaily: r3(avgDaily),
    safetyStock: r3(safetyStock),
    reorderPoint: r3(reorderPoint),
    daysLeft: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
    status,
    suggested: r3(suggestedPacks * pack),
    suggestedPacks,
  };
}
