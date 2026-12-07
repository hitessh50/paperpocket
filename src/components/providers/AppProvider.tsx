"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { CLOUD_ENABLED } from "@/lib/config";
import { LOCAL_USER_ID, openDb } from "@/lib/db/local";
import { supabase } from "@/lib/supabase/client";
import { startSync } from "@/lib/sync/engine";
import { applyTheme } from "@/lib/theme";
import { SignIn } from "@/components/layout/SignIn";
import { Spinner } from "@/components/ui/misc";

interface AppCtx {
  mode: "local" | "cloud";
  userId: string;
  email: string | null;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

const LAST_USER_KEY = "pp:lastUser";

type State =
  | { phase: "booting" }
  | { phase: "signed-out" }
  | { phase: "ready"; userId: string; email: string | null };

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ phase: "booting" });

  const enter = useCallback((userId: string, email: string | null) => {
    openDb(userId);
    setState((s) => (s.phase === "ready" && s.userId === userId ? s : { phase: "ready", userId, email }));
  }, []);

  useEffect(() => {
    applyTheme();
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => applyTheme();
    mq.addEventListener("change", onScheme);

    // Ask the browser to keep our IndexedDB data (PDFs, notes) from eviction.
    void navigator.storage?.persist?.().catch(() => {});

    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("SW failed", e));
    }

    if (!CLOUD_ENABLED) {
      // IndexedDB only exists in the browser, so the library opens after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      enter(LOCAL_USER_ID, null);
      return () => mq.removeEventListener("change", onScheme);
    }

    const sb = supabase()!;
    const fromSession = (s: Session | null) => {
      if (s?.user) {
        localStorage.setItem(LAST_USER_KEY, JSON.stringify({ id: s.user.id, email: s.user.email ?? null }));
        enter(s.user.id, s.user.email ?? null);
      } else {
        setState({ phase: "signed-out" });
      }
    };
    sb.auth
      .getSession()
      .then(({ data }) => {
        if (data.session) return fromSession(data.session);
        // Offline with an expired token: keep working on the device copy.
        const last = localStorage.getItem(LAST_USER_KEY);
        if (last && !navigator.onLine) {
          const u = JSON.parse(last) as { id: string; email: string | null };
          return enter(u.id, u.email);
        }
        fromSession(null);
      })
      .catch(() => {
        const last = localStorage.getItem(LAST_USER_KEY);
        if (last) {
          const u = JSON.parse(last) as { id: string; email: string | null };
          enter(u.id, u.email);
        } else setState({ phase: "signed-out" });
      });
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        localStorage.removeItem(LAST_USER_KEY);
        setState({ phase: "signed-out" });
      } else if (session) fromSession(session);
    });
    return () => {
      sub.subscription.unsubscribe();
      mq.removeEventListener("change", onScheme);
    };
  }, [enter]);

  const ready = state.phase === "ready";
  useEffect(() => {
    if (!ready) return;
    return startSync();
  }, [ready]);

  const signOut = useCallback(async () => {
    await supabase()?.auth.signOut();
  }, []);

  if (state.phase === "booting") {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner size={22} />
      </div>
    );
  }
  if (state.phase === "signed-out") return <SignIn />;

  return (
    <Ctx.Provider
      value={{ mode: CLOUD_ENABLED ? "cloud" : "local", userId: state.userId, email: state.email, signOut }}
    >
      {/* Remount the tree when the account changes so no data leaks between users. */}
      <div key={state.userId} className="contents">
        {children}
      </div>
    </Ctx.Provider>
  );
}
