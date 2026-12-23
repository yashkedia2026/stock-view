import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { atm, join, type Layout, type Sample } from "../lib/premium";
import type { History, Expiry } from "../lib/option-chain";
import { nowIST, tradingHours, type Segment } from "../lib/market";
export const dateOf = (time: number) =>
  new Date(time * 1000).toISOString().slice(0, 10);
export function usePremium(
  chain: Expiry | undefined,
  layout: Layout,
  date: string,
  segment: Segment,
  vix?: string,
) {
  const { call, put, follow, syntheticATM, overlay } = layout;
  const key = JSON.stringify([
    chain?.date,
    date,
    call,
    put,
    follow,
    syntheticATM,
    overlay,
    vix,
  ]);
  const [state, set] = useState<{
    key: string;
    rows: Sample[];
    failed?: boolean;
  }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!chain) return;
    const expiry = chain;
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function load() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const data: History = {};
        async function fetchSeries(keys: (string | undefined)[]) {
          const pending = Array.from(
            new Set(keys.filter((k): k is string => !!k && !data[k])),
          );
          while (pending.length) {
            if (signal.aborted || document.hidden) return;
            Object.assign(
              data,
              await market<History>(
                "oi-history",
                { ids: pending.splice(0, 4).join(","), date },
                signal,
              ),
            );
          }
        }
        const c = expiry.strikes.find((s) => s.strike === call),
          p = expiry.strikes.find((s) => s.strike === put);
        const extras = [
          expiry.spot,
          overlay === "future" ? expiry.future : undefined,
          overlay === "vix" ? vix : undefined,
        ];
        if (follow) {
          await fetchSeries(extras);
          const strikes = new Set(
            (data[expiry.spot ?? ""] ?? []).map((m) => atm(expiry, m[1])),
          );
          await fetchSeries([...strikes].flatMap((s) => [s?.CE, s?.PE]));
          if (syntheticATM) {
            const reference = join(
              expiry,
              { expiry: expiry.date, call, put, follow: true },
              data,
            );
            await fetchSeries(
              reference.flatMap((r) => {
                const strike = atm(expiry, r.synthetic!);
                return [strike?.CE, strike?.PE];
              }),
            );
          }
        } else await fetchSeries([c?.CE, p?.PE, ...extras]);
        if (!signal.aborted && !document.hidden)
          set({
            key,
            rows: join(
              expiry,
              { expiry: expiry.date, call, put, follow, syntheticATM },
              data,
              vix,
            ).filter((r) => r.time + 60 <= nowIST()),
          });
      } catch {
        if (!signal.aborted) set({ key, rows: [], failed: true });
      } finally {
        busy = false;
      }
    }
    load();
    const timer = setInterval(() => {
      if (date === dateOf(nowIST()) && tradingHours(segment)) load();
    }, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [
    chain,
    key,
    date,
    segment,
    vix,
    call,
    put,
    follow,
    syntheticATM,
    overlay,
    attempt,
  ]);
  return {
    rows: state?.key === key ? state.rows : [],
    loading: state?.key !== key,
    failed: state?.key === key && state.failed,
    retry: () => retry((n) => n + 1),
  };
}
