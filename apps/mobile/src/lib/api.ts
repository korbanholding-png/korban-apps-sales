import Constants from "expo-constants";
import { secure } from "./storage";

export interface Session {
  apiUrl: string;
  token: string;
  fullName: string;
  companyId: string;
  companyName: string;
  siteId?: string;
  siteName?: string;
}

const KEY = "korban.session";
export const defaultApiUrl = (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? "http://localhost:3000";

export async function loadSession(): Promise<Session | null> {
  const raw = await secure.get(KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export async function storeSession(s: Session | null) {
  if (s) await secure.set(KEY, JSON.stringify(s));
  else await secure.remove(KEY);
}

/** Erreur renvoyée par l'API (status HTTP) ; status 0 = pas de réseau. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function request<T>(
  apiUrl: string,
  path: string,
  opts: { method?: string; body?: unknown; token?: string; companyId?: string } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/v1${path}`, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: {
        "content-type": "application/json",
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.companyId ? { "x-company-id": opts.companyId } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Pas de connexion au serveur");
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join(", ") : (data?.message ?? `Erreur ${res.status}`);
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

/** Appel authentifié avec la session courante. */
export function call<T>(s: Session, path: string, body?: unknown, method?: string) {
  return request<T>(s.apiUrl, path, { body, method, token: s.token, companyId: s.companyId });
}
