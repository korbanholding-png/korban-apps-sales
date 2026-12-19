/** Montant en F CFA avec séparateur de milliers, chiffres latins, isolé pour l'arabe. */
export function money(value: number) {
  const s = Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return `\u2066${s} F\u2069`;
}

export const today = () => new Date().toISOString().slice(0, 10);

/** Identifiant unique d'une vente créée sur l'appareil. */
export function newClientRef() {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `m-${Date.now().toString(36)}-${rnd}`;
}
