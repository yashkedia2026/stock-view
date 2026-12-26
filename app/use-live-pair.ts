import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { nowIST, tradingHours, type Quote, type Segment } from "../lib/market";
import type { Expiry } from "../lib/option-chain";
import {
  atm,
  liveMatch,
  freshQuote,
  quotedFuture,
  type Layout,
  type Sample,
} from "../lib/premium";

type Feed = {
  key: string;
  samples: Sample[];
  quotes: Record<string, Quote>;
  keys: string[];
  issue?: string;
};
export function useLivePair(
  chain: Expiry,
  layout: Layout,
  segment: Segment,
  enabled: boolean,
) {
  const { call, put, follow, instrumentKey } = layout;
  const key = JSON.stringify([
    instrumentKey,
    chain.date,
    call,
    put,
    follow,
    enabled,
  ]);
  const [feed, set] = useState<Feed>();
  useEffect(() => {
    set(undefined);
    if (!enabled) return;
    const ref = chain.spot ?? chain.future;
    let state: Feed = { key, quotes: {}, keys: [], samples: [] };
    let timer: ReturnType<typeof setTimeout>,
      request: AbortController | undefined;
    let failures = 0,
      target = call,
      retryAt = 0;
    const ids = (c: number, p: number) =>
      [
        ref,
        chain.strikes.find((s) => s.strike === c)?.CE,
        chain.strikes.find((s) => s.strike === p)?.PE,
      ].filter((k): k is string => !!k);
    function publish(patch: Partial<Feed>) {
      state = { ...state, ...patch };
      set(state);
    }
    async function tick() {
      if (document.hidden || request) return;
      if (!tradingHours(segment)) {
        if (state.samples.length)
          publish({ samples: [], quotes: {}, keys: [] });
        timer = setTimeout(tick, 3000);
        return;
      }
      if (Date.now() < retryAt) {
        timer = setTimeout(tick, retryAt - Date.now());
        return;
      }
      const started = Date.now(),
        controller = new AbortController();
      request = controller;
      const { signal } = controller;
      let keys = ids(follow ? target : call, follow ? target : put);
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const quotes = await market<Record<string, Quote>>(
          "live-quotes",
          { ids: keys.join(",") },
          signal,
        );
        if (signal.aborted) return;
        const now = nowIST(),
          reference = ref ? quotes[ref] : undefined;
        if (!tradingHours(segment, now)) return;
        let chosen = call;
        if (follow) {
          if (!freshQuote(reference, now))
            return publish({ issue: "Reference delayed", quotes, keys });
          async function fetchMissing(ids: string[]) {
            const missing = ids.filter((id) => !quotes[id]);
            if (!missing.length) return;
            Object.assign(
              quotes,
              await market<Record<string, Quote>>(
                "live-quotes",
                { ids: missing.join(",") },
                signal,
              ),
            );
            signal.throwIfAborted();
          }
          const seed = atm(chain, reference!.price);
          if (!seed) return publish({ issue: "ATM unavailable", quotes, keys });
          if (target !== seed.strike) {
            target = seed.strike;
            await fetchMissing([seed.CE, seed.PE]);
          }
          const strike = atm(chain, quotedFuture(seed, quotes, nowIST()));
          if (!strike)
            return publish({
              issue: "Synthetic future unavailable",
              quotes,
              keys,
            });
          chosen = strike.strike;
          keys = ids(chosen, chosen);
          if (chosen !== seed.strike)
            await fetchMissing([strike.CE, strike.PE]);
          if (
            !freshQuote(reference, nowIST()) ||
            !quotedFuture(seed, quotes, nowIST())
          )
            return publish({ issue: "Reference delayed", quotes, keys });
        }
        failures = 0;
        const previous = state.samples.at(-1);
        const { sample, issue } = liveMatch(
          chain,
          {
            expiry: chain.date,
            call: chosen,
            put: follow ? chosen : put,
            follow: false,
          },
          quotes,
          nowIST(),
          previous,
        );
        if (!sample) return publish({ issue, quotes, keys });
        if (
          !tradingHours(segment, nowIST()) ||
          !keys
            .filter((k) => k !== ref)
            .every((k) => tradingHours(segment, quotes[k].updated))
        )
          return publish({ issue: "Outside session" });
        if (
          previous?.time === sample.time &&
          (previous.ce.price !== sample.ce.price ||
            previous.pe.price !== sample.pe.price ||
            previous.call !== sample.call ||
            previous.put !== sample.put)
        )
          return publish({ issue: "Awaiting new timestamp" });
        if (
          keys.some(
            (k) => quotes[k] && state.quotes[k]?.updated > quotes[k].updated,
          )
        )
          return publish({ issue: "Out of order" });
        publish({
          samples:
            previous?.time === sample.time
              ? state.samples
              : [...state.samples, sample],
          quotes,
          keys,
          issue: undefined,
        });
      } catch (error) {
        if (request !== controller) return;
        failures++;
        if ((error as { status?: number }).status === 429)
          failures = Math.max(4, failures);
        publish({ issue: "Feed delayed" });
      } finally {
        clearTimeout(timeout);
        if (request === controller) {
          request = undefined;
          if (signal.aborted) publish({ issue: "Feed delayed" });
          retryAt = started + Math.min(60000, 3000 * 2 ** failures);
          timer = setTimeout(tick, Math.max(250, retryAt - Date.now()));
        }
      }
    }
    function visibility() {
      clearTimeout(timer);
      request?.abort();
      request = undefined;
      publish({ issue: "Refreshing" });
      if (!document.hidden) {
        if (!failures) retryAt = 0;
        void tick();
      }
    }
    void tick();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timer);
      request?.abort();
      request = undefined;
    };
  }, [chain, key, call, put, follow, segment, enabled]);
  return enabled && feed?.key === key ? feed : undefined;
}
