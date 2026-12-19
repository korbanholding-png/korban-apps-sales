import { ApiError, call, type Session } from "./api";
import { getJson, setJson } from "./storage";

/** Données de référence gardées sur l'appareil pour vendre sans réseau. */
export interface Product {
  id: string; sku: string; barcode: string | null; name: string; salePrice: number; purchasePrice: number;
  vatRateBp: number; trackLots: boolean; baseUnit: string;
  units?: Array<{ unit: string; factor: number | string; barcode: string | null }>;
}
export interface Treasury { id: string; name: string; kind: "CASH" | "BANK" | "MOBILE_MONEY" }
export interface Site { id: string; name: string }

export interface PendingSale {
  clientRef: string;
  createdAt: string;
  total: number;
  body: {
    siteId: string; docType: "TICKET"; clientRef: string; date: string;
    lines: Array<{ productId: string; quantity: number }>;
    payments: Array<{ treasuryAccountId: string; method: string; amount: number }>;
  };
  /** Refus du serveur (stock insuffisant…) : la vente reste à corriger. */
  error?: string;
}

const k = (s: Session, name: string) => `korban.${s.companyId}.${name}`;

export async function refreshCatalog(s: Session) {
  const [products, treasury, sites] = await Promise.all([
    call<Product[]>(s, "/products"),
    call<Treasury[]>(s, "/treasury-accounts"),
    call<Site[]>(s, "/sites"),
  ]);
  await Promise.all([setJson(k(s, "products"), products), setJson(k(s, "treasury"), treasury), setJson(k(s, "sites"), sites)]);
  return { products, treasury, sites };
}

export async function cachedCatalog(s: Session) {
  return {
    products: await getJson<Product[]>(k(s, "products"), []),
    treasury: await getJson<Treasury[]>(k(s, "treasury"), []),
    sites: await getJson<Site[]>(k(s, "sites"), []),
  };
}

/** Trouve un article par code-barres, y compris celui d'un carton (quantité = nombre d'unités du carton). */
export function findByBarcode(products: Product[], code: string): { product: Product; quantity: number } | null {
  for (const p of products) {
    if (p.barcode === code) return { product: p, quantity: 1 };
    const u = p.units?.find((x) => x.barcode === code);
    if (u) return { product: p, quantity: Number(u.factor) };
  }
  return null;
}

export const pendingSales = (s: Session) => getJson<PendingSale[]>(k(s, "pending"), []);

export async function enqueueSale(s: Session, sale: PendingSale) {
  const list = await pendingSales(s);
  await setJson(k(s, "pending"), [...list, sale]);
}

export async function dropPending(s: Session, clientRef: string) {
  const list = await pendingSales(s);
  await setJson(k(s, "pending"), list.filter((p) => p.clientRef !== clientRef));
}

/**
 * Envoie les ventes en attente, dans l'ordre. Le serveur reconnaît une vente déjà reçue
 * (clientRef), donc un renvoi après coupure ne crée jamais de doublon.
 */
export async function syncPending(s: Session): Promise<{ sent: number; left: number; offline: boolean }> {
  const list = await pendingSales(s);
  const left: PendingSale[] = [];
  let sent = 0;
  let offline = false;
  for (const sale of list) {
    if (offline) {
      left.push(sale);
      continue;
    }
    try {
      await call(s, "/sales", sale.body);
      sent++;
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 0 || err.status >= 500 || err.status === 401) {
        offline = true;
        left.push(sale);
      } else {
        left.push({ ...sale, error: err.message });
      }
    }
  }
  await setJson(k(s, "pending"), left);
  return { sent, left: left.length, offline };
}
