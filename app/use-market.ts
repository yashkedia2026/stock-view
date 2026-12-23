import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { restoreFutures } from "../lib/contracts";
import { supabase, market } from "../lib/account";
import { hasOpenInterest, type InterestMap } from "../lib/open-interest";
import {
  expired,
  applyQuote,
  nowIST,
  tradingHours,
  segmentOf,
  type Bar,
  type Instrument,
  type Quote,
  type Workspace,
} from "../lib/market";

export function useWorkspace(user: User | null) {
  const userId = user?.id;
  const storageKey = "stock-view-live";
  const [workspace, setWorkspace] = useState<Workspace>();
  const [problem, setProblem] = useState("");
  const [retry, setRetry] = useState(0);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => {
    let stopped = false;
    setProblem("");
    setSaveError(false);
    async function load() {
      const status = await market<{ market: boolean }>("status");
      if (!status.market)
        throw Error("Market data is unavailable. Please try again.");
      let state: Workspace | undefined;
      if (supabase && userId) {
        const { data, error } = await supabase
          .from("workspaces")
          .select("state")
          .eq("user_id", userId)
          .eq("mode", storageKey)
          .maybeSingle();
        if (error) throw Error("Couldn’t load your saved watchlist.");
        if (data?.state) state = data.state;
      } else {
        try {
          state = JSON.parse(localStorage.getItem(storageKey) || "null");
        } catch {}
      }
      if (stopped) return;
      if (state) {
        const today = new Date(nowIST() * 1000).toISOString().slice(0, 10);
        state = await restoreFutures(state, today, (segment, symbols) =>
          market<Instrument[]>("futures", {
            segment,
            symbols: symbols.join(","),
          }),
        );
      } else {
        const list = await market<Instrument[]>("initial");
        if (!list.length) throw Error("No instruments available.");
        state = { list, active: list[0], interval: "1D", range: "6M" };
      }
      if (!stopped) {
        setWorkspace(state);
      }
    }
    load().catch((e) => {
      if (!stopped) setProblem(e.message);
    });
    return () => {
      stopped = true;
    };
  }, [userId, retry]);
  const saves = useRef(Promise.resolve());
  useEffect(() => {
    if (!workspace) return;
    if (!userId) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(workspace));
      } catch {
        setSaveError(true);
      }
      return;
    }
    const timer = setTimeout(() => {
      saves.current = saves.current
        .then(async () => {
          const { error } = await supabase!.from("workspaces").upsert(
            {
              user_id: userId,
              mode: storageKey,
              state: workspace,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id,mode" },
          );
          setSaveError(Boolean(error));
        })
        .catch(() => setSaveError(true));
    }, 200);
    return () => clearTimeout(timer);
  }, [userId, workspace]);
  return {
    user,
    problem,
    saveError,
    retry: () => setRetry((n) => n + 1),
    state: workspace,
    setWorkspace,
  };
}

function instrumentIds(items: Instrument[]) {
  return [...new Set(items.map((item) => item.key))].sort().join(",");
}

// Poll separately so a slow or unavailable OI feed never holds up prices.
function useOpenInterest(ids: string) {
  const [interest, setInterest] = useState<InterestMap>({});
  useEffect(() => {
    if (!ids) {
      setInterest({});
      return;
    }
    const keys = ids.split(",");
    const controller = new AbortController();
    const { signal } = controller;
    let loading = false;
    async function refresh() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const next = await market<InterestMap>(
          "oi",
          { ids },
          AbortSignal.any([signal, AbortSignal.timeout(18000)]),
        );
        if (!signal.aborted) setInterest(next);
      } catch {
        if (!signal.aborted) setInterest({});
      } finally {
        loading = false;
      }
    }
    refresh();
    const timer = setInterval(() => {
      if (keys.some((key) => tradingHours(segmentOf(key)))) refresh();
    }, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ids]);
  return interest;
}

export function usePrices(
  state: Workspace,
  showChart = true,
  skipActive = false,
) {
  const { active, interval, list } = state;
  const items = [active, ...list].filter(
    (item) => !item.unavailable && !expired(item),
  );
  const ids = instrumentIds(
    skipActive ? items.filter((item) => item.key !== active.key) : items,
  );
  const derivativeIds = instrumentIds(
    items.filter(
      (item) => item.segment === "NSEFO" || item.segment === "BSEFO",
    ),
  );
  // Refresh legacy saved instruments without delaying price data or assuming a lot size.
  const [contracts, setContracts] = useState<Instrument[]>([]);
  useEffect(() => {
    if (!derivativeIds) return;
    const controller = new AbortController();
    market<Instrument[]>("contracts", { ids: derivativeIds }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setContracts(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setContracts([]);
      });
    return () => controller.abort();
  }, [derivativeIds]);
  function resolve(item: Instrument) {
    return (
      contracts.find(
        (c) =>
          c.key === item.key &&
          c.symbol === item.symbol &&
          c.expiry === item.expiry &&
          c.kind === item.kind &&
          c.strike === item.strike,
      ) ?? item
    );
  }
  const interest = useOpenInterest(
    instrumentIds(items.filter(hasOpenInterest)),
  );
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [poll, setPoll] = useState({
    pending: false,
    failed: false,
    nextAt: 0,
  });
  const [chart, setChart] = useState<{
    id: string;
    bars: Bar[];
    error: boolean;
  }>();
  const id = active.key + interval;
  const open = tradingHours(active.segment);
  useEffect(() => {
    if (!ids) return;
    const keys = ids.split(",");
    const controller = new AbortController();
    const { signal } = controller;
    let loading = false;
    let timer: ReturnType<typeof setTimeout>;
    const delay = 10_000;
    async function refresh(force = false) {
      if (loading || document.hidden) return;
      const nextAt = Date.now() + delay;
      const trading = keys.some((k) => tradingHours(segmentOf(k)));
      if (!force && !trading) {
        setPoll((prev) => ({ ...prev, nextAt }));
        timer = setTimeout(refresh, delay);
        return;
      }
      loading = true;
      setPoll((prev) => ({ ...prev, pending: true, nextAt }));
      let failed = true;
      try {
        const next = await market<Record<string, Quote>>(
          "quotes",
          { ids },
          AbortSignal.any([signal, AbortSignal.timeout(18000)]),
        );
        if (signal.aborted) return;
        failed = keys.some((key) => !next[key]?.updated);
        setQuotes((prev) => {
          const merged = { ...prev };
          for (const key of keys) {
            const q = next[key];
            if (q && (!prev[key] || q.updated >= prev[key].updated))
              merged[key] = q;
          }
          return merged;
        });
      } catch {
        // Keep the last good quotes visible while retrying.
      } finally {
        loading = false;
        if (!signal.aborted) {
          setPoll({ pending: false, failed, nextAt });
          timer = setTimeout(refresh, Math.max(0, nextAt - Date.now()));
        }
      }
    }
    function resume() {
      clearTimeout(timer);
      if (!document.hidden) refresh(true);
    }
    resume();
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [ids]);
  const q =
    active.unavailable || expired(active) ? undefined : quotes[active.key];
  const stale = Boolean(open && q && Math.abs(nowIST() - q.updated) > 90);
  const freshQuote = open && !stale ? q : undefined;
  const quoteOnlyIndex = active.segment === "MCXFO" && active.kind === "INDEX";
  // History and quotes arrive independently. Merge whichever arrives second.
  const receiveHistory = useEffectEvent((bars: Bar[]) => {
    setChart({
      id,
      bars:
        freshQuote && (!quoteOnlyIndex || bars.length)
          ? applyQuote(bars, freshQuote, interval, active.segment)
          : bars,
      error: false,
    });
  });
  useEffect(() => {
    if (!freshQuote) return;
    setChart((prev) => {
      if (
        prev?.id !== id ||
        ((prev.error || quoteOnlyIndex) && !prev.bars.length)
      )
        return prev;
      return {
        ...prev,
        bars: applyQuote(prev.bars, freshQuote, interval, active.segment),
      };
    });
  }, [freshQuote, id, interval, active.segment, quoteOnlyIndex]);
  useEffect(() => {
    if (!showChart) return;
    if (active.unavailable || expired(active)) {
      setChart({ id, bars: [], error: false });
      return;
    }
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const bars = await market<Bar[]>(
          "candles",
          { ids: active.key, interval },
          controller.signal,
        );
        if (!controller.signal.aborted) receiveHistory(bars);
      } catch {
        if (!controller.signal.aborted)
          setChart((prev) => ({
            id,
            bars: prev?.id === id ? prev.bars : [],
            error: true,
          }));
      } finally {
        loading = false;
      }
    }
    refresh();
    const timer = setInterval(() => {
      if (tradingHours(active.segment)) refresh();
    }, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active.key, interval, id, active, showChart]);
  return {
    resolve,
    interest,
    quotes,
    quote: q,
    bars: chart?.id === id ? chart.bars : undefined,
    open,
    poll,
    delayed:
      poll.failed ||
      Boolean(showChart && chart?.id === id && chart.error) ||
      stale,
  };
}
