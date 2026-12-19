import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { loadSession, storeSession, type Session } from "./api";

interface SessionCtx {
  session: Session | null;
  ready: boolean;
  setSession: (s: Session | null) => Promise<void>;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setState] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    loadSession().then((s) => {
      setState(s);
      setReady(true);
    });
  }, []);
  const setSession = useCallback(async (s: Session | null) => {
    await storeSession(s);
    setState(s);
  }, []);
  return <Ctx.Provider value={{ session, ready, setSession }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession hors du SessionProvider");
  return v;
}
