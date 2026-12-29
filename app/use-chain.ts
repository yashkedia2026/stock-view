import { useEffect, useEffectEvent, useRef, useState } from "react";
import { market } from "../lib/account";
import {
  nowIST,
  startDay,
  tradingHours,
  type Quote,
  type Segment,
} from "../lib/market";
import type { InterestMap } from "../lib/open-interest";
import type { History, Minute, Snapshot } from "../lib/option-chain";

function usePoll(
  ids: string,
  segment: Segment,
  load: (signal: AbortSignal) => Promise<void>,
) {
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const latest = useEffectEvent(load);
  useEffect(() => {
    if (!ids) return;
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function run() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        await latest(signal);
        if (!signal.aborted) setFailed(false);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        busy = false;
      }
    }
    run();
    const timer = setInterval(() => {
      if (tradingHours(segment)) run();
    }, 30000);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearInterval(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", run);
    };
  }, [ids, segment, refresh]);
  return { failed, retry: () => setRefresh((v) => v + 1) };
}

export function useReference(ids: string, segment: Segment) {
  const [prices, setPrices] = useState<Record<string, Quote>>();
  const status = usePoll(ids, segment, async (signal) => {
    const next = await market<Record<string, Quote>>("quotes", { ids }, signal);
    if (!signal.aborted) setPrices(next);
  });
  return { prices, ...status };
}

// Keep the last observation per minute for rolling windows after the initial backfill.
function record(previous: History, next: Snapshot) {
  const result = { ...previous };
  for (const [id, quote] of Object.entries(next.quotes)) {
    if (!quote.updated || startDay(quote.updated) !== startDay(nowIST()))
      continue;
    const time = Math.floor(quote.updated / 60) * 60;
    const oi = next.interest[id];
    const value =
      oi && Math.floor(oi.updated / 60) * 60 === time ? oi.value : null;
    const points = previous[id] ?? [];
    if (time < (points.at(-1)?.[0] ?? 0)) continue;
    if (
      value == null &&
      points.at(-1)?.[0] === time &&
      points.at(-1)?.[2] != null
    )
      continue;
    const point: Minute = [time, quote.price, value];
    result[id] =
      points.at(-1)?.[0] === time
        ? [...points.slice(0, -1), point]
        : [...points, point];
  }
  return result;
}

// A short in-memory cache avoids replaying a full sequence of requests on tab changes.
const recent = new Map<string, { expires: number; series: Minute[] }>();
export function useChain<T extends { ids: string }>(
  select: (snapshot: Snapshot, history: History) => T,
  reference: string,
  segment: Segment,
  referenceQuote: Quote | undefined,
  expiryIds: string,
  replay: boolean,
) {
  const [snapshot, setSnapshot] = useState<Snapshot>({
    interest: {},
    quotes: {},
  });
  const [history, setHistory] = useState<History>({});
  const selection = select(snapshot, history);
  const { ids } = selection;
  const [expiryInterest, setExpiryInterest] = useState<InterestMap>();
  // Only replay needs minute history outside the chart window.
  const historyIds = replay
    ? [...new Set([ids, expiryIds].join(",").split(",").filter(Boolean))].join(
        ",",
      )
    : ids;
  useEffect(() => {
    if (reference && referenceQuote) {
      setHistory((prev) =>
        record(prev, { interest: {}, quotes: { [reference]: referenceQuote } }),
      );
    }
  }, [reference, referenceQuote]);
  const [loaded, setLoaded] = useState("");
  const [historyError, setHistoryError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const completed = useRef(new Set<string>());
  const status = usePoll(ids + "|" + expiryIds, segment, async (signal) => {
    const keys = ids.split(",").filter(Boolean);
    const all: InterestMap = {};
    try {
      for (let i = 0; i < keys.length; i += 50) {
        if (signal.aborted || document.hidden) return;
        const batch = keys.slice(i, i + 50);
        const next = await market<Snapshot>(
          "oi-snapshot",
          { ids: batch.join(",") },
          signal,
        );
        if (signal.aborted) return;
        Object.assign(all, next.interest);
        setSnapshot((prev) => {
          const interest = { ...prev.interest },
            quotes = { ...prev.quotes };
          for (const key of batch) {
            delete interest[key];
            delete quotes[key];
          }
          return {
            interest: { ...interest, ...next.interest },
            quotes: { ...quotes, ...next.quotes },
          };
        });
        setHistory((prev) => record(prev, next));
      }
      setLoaded(ids);
      // Reuse visible OI and request only OI for the rest. Publish atomically
      // so Max Pain never mixes partial batches from different refreshes.
      const visible = new Set(keys);
      const extra = expiryIds.split(",").filter((k) => k && !visible.has(k));
      for (let i = 0; i < extra.length; i += 50) {
        if (signal.aborted || document.hidden) return;
        const ids = extra.slice(i, i + 50).join(",");
        Object.assign(all, await market<InterestMap>("oi", { ids }, signal));
      }
    } catch (error) {
      // A failed batch still leaves usable OI from this refresh.
      if (!signal.aborted) setExpiryInterest(all);
      throw error;
    }
    if (!signal.aborted) setExpiryInterest(all);
  });
  useEffect(() => {
    if (!historyIds) return;
    const controller = new AbortController();
    const { signal } = controller;
    const keys = historyIds.split(",");
    if (reference && !keys.includes(reference)) keys.splice(2, 0, reference);
    let busy = false;
    async function fill() {
      if (busy || document.hidden) return;
      busy = true;
      setHistoryError(false);
      try {
        function merge(batch: string[], next: History) {
          batch.forEach((k) => completed.current.add(k));
          setHistory((prev) => {
            const merged = { ...prev };
            for (const id of batch) {
              const series = next[id] ?? [];
              const last = series.at(-1)?.[0] ?? 0;
              merged[id] = [
                ...series,
                ...(prev[id] ?? []).filter((p) => p[0] > last),
              ];
            }
            return merged;
          });
        }
        const cached: History = {};
        const today = startDay(nowIST());
        const pending = keys.filter((key) => {
          if (completed.current.has(key)) return false;
          const hit = recent.get(key);
          if (
            !hit ||
            hit.expires < Date.now() ||
            !hit.series.length ||
            hit.series[0][0] < today
          )
            return true;
          cached[key] = hit.series;
          return false;
        });
        if (Object.keys(cached).length) merge(Object.keys(cached), cached);
        // Prioritise the reference pair before requesting the reference and outer strikes.
        let first = true;
        while (pending.length) {
          if (signal.aborted || document.hidden) return;
          const batch = pending.splice(0, first ? 2 : 4);
          first = false;
          const next = await market<History>(
            "oi-history",
            { ids: batch.join(",") },
            AbortSignal.any([signal, AbortSignal.timeout(45000)]),
          );
          if (signal.aborted) return;
          for (const key of batch) {
            if (!next[key]?.length) continue;
            if (recent.size >= 160) recent.delete(recent.keys().next().value!);
            recent.set(key, { series: next[key], expires: Date.now() + 90000 });
          }
          merge(batch, next);
        }
      } catch {
        if (!signal.aborted) setHistoryError(true);
      } finally {
        busy = false;
      }
    }
    fill();
    document.addEventListener("visibilitychange", fill);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", fill);
    };
  }, [historyIds, reference, attempt]);
  const remaining = historyIds
    ? historyIds.split(",").filter((k) => !completed.current.has(k)).length
    : 0;
  return {
    selection,
    expiryInterest,
    snapshot,
    history,
    remaining,
    historyError,
    loading: loaded !== ids,
    failed: status.failed,
    retry: () => {
      if (status.failed) status.retry();
      setAttempt((n) => n + 1);
    },
  };
}
