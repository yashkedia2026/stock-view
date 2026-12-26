"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { market, supabase } from "../lib/account";
import Landing from "./landing";
import AuthScreen from "./auth-screen";

const Terminal = dynamic(() => import("./terminal"), {
  loading: () => <main className="loading">Opening StockView…</main>,
});

export default function Page() {
  const [user, setUser] = useState<User | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [local, setLocal] = useState(false);

  useEffect(() => {
    if (!supabase) {
      // Only the explicitly enabled loopback workspace can run without auth.
      market<{ local: boolean; market: boolean }>("status")
        .then((status) => setLocal(status.local && status.market))
        .catch(() => setLocal(false));
      return;
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (!session) setRecovery(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (recovery)
    return (
      <>
        <Landing />
        <AuthScreen
          initialMode="New password"
          close={() => setRecovery(false)}
        />
      </>
    );
  if (user || local) return <Terminal key={user?.id || "local"} user={user} />;
  return <Landing />;
}
