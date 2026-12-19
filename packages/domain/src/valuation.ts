import { assertXof, roundXof, type Xof } from "./money.ts";

/**
 * Valorisation des stocks au coût moyen unitaire pondéré (CMUP), recalculé à chaque entrée,
 * méthode admise par le SYSCOHADA révisé (le DEPS est interdit).
 */
export interface StockPosition {
  quantity: number;
  /** Valeur totale du stock, en F CFA. */
  value: Xof;
}

export const EMPTY_POSITION: StockPosition = { quantity: 0, value: 0 };

export function averageUnitCost(position: StockPosition): number {
  return position.quantity > 0 ? position.value / position.quantity : 0;
}

/** Entrée en stock (réception d'achat, retour client, ajustement positif). */
export function receive(position: StockPosition, quantity: number, unitCost: Xof): StockPosition {
  if (!(quantity > 0)) throw new Error("La quantité reçue doit être positive");
  assertXof(unitCost, "coût unitaire");
  return {
    quantity: position.quantity + quantity,
    value: position.value + roundXof(quantity * unitCost),
  };
}

/**
 * Sortie de stock (vente, perte, transfert sortant) au CMUP.
 * Retourne la nouvelle position et le coût de la sortie.
 * La dernière unité emporte toute la valeur restante, pour ne jamais laisser de reliquat d'arrondi.
 */
export function issue(
  position: StockPosition,
  quantity: number,
  options: { allowNegative?: boolean } = {},
): { position: StockPosition; cost: Xof } {
  if (!(quantity > 0)) throw new Error("La quantité sortie doit être positive");
  if (quantity > position.quantity && !options.allowNegative) {
    throw new Error(
      `Stock insuffisant : ${position.quantity} disponible(s), ${quantity} demandé(s)`,
    );
  }
  const cost =
    quantity >= position.quantity
      ? position.value + roundXof((quantity - position.quantity) * averageUnitCost(position))
      : roundXof(quantity * averageUnitCost(position));
  return {
    position: { quantity: position.quantity - quantity, value: position.value - cost },
    cost,
  };
}
