"use client";

/** Session conservée dans le navigateur : jeton et entreprise active. */
export interface Session {
  token: string;
  fullName: string;
  companyId: string;
  companyName: string;
}

const KEY = "korban.session";

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function saveSession(s: Session) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function clearSession() {
  localStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Appel de l'API ; ajoute le jeton et l'entreprise active, renvoie le JSON ou lève ApiError. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const session = init.auth === false ? null : getSession();
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: {
      "content-type": "application/json",
      ...(session ? { authorization: `Bearer ${session.token}`, "x-company-id": session.companyId } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && session) {
      clearSession();
      window.location.href = "/connexion";
    }
    const msg = Array.isArray(data?.message) ? data.message.join(", ") : data?.message ?? res.statusText;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
