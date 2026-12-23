import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { nowIST, tradingHours, type Quote, type Segment } from "../lib/market";
import type { Expiry } from "../lib/option-chain";
import {
  atm,
  liveMatch,
  freshQuote,
  type Layout,
  type Sample,
} from "../lib/premium";

type Feed = {
  key: string;
  samples: Sample[];
  quotes: Record<string, Quote>;
  keys: string[];
  issue?: string;
  syntheticStrike?: number;
};
export function useLivePair(
  chain: Expiry,
  layout: Layout,
  segment: Segment,
  enabled: boolean,
) {
  const { call, put, follow, syntheticATM, instrumentKey } = layout;
  const key = JSON.stringify([
    instrumentKey,
    chain.date,
    call,
    put,
    follow,
    syntheticATM,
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
        let syntheticStrike: number | undefined;
        if (follow) {
          if (!freshQuote(reference, now))
            return publish({ issue: "Reference delayed", quotes, keys });
          const spot = atm(chain, reference!.price)?.strike;
          if (spot == null) return publish({ issue: "ATM unavailable" });
          const shifted = target !== spot;
          target = spot;
          if (shifted) return publish({ issue: "Updating ATM", quotes, keys });
          chosen = spot;
          if (syntheticATM) {
            // Resolve synthetic ATM from the spot pair, never recursively from the last synthetic pair.
            const seed = liveMatch(
              chain,
              { expiry: chain.date, call: spot, put: spot, follow: false },
              quotes,
              now,
            );
            if (!seed.sample)
              return publish({ issue: seed.issue, quotes, keys });
            chosen = atm(chain, seed.sample.synthetic!)!.strike;
            syntheticStrike = chosen;
            if (chosen !== spot) {
              const extra = ids(chosen, chosen).filter(
                (k) => !keys.includes(k),
              );
              Object.assign(
                quotes,
                await market<Record<string, Quote>>(
                  "live-quotes",
                  { ids: extra.join(",") },
                  signal,
                ),
              );
              if (signal.aborted) return;
              if (!keys.every((k) => freshQuote(quotes[k], nowIST())))
                return publish({ issue: "Reference delayed" });
              keys = ids(chosen, chosen);
            }
          }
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
          syntheticStrike,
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
  }, [chain, key, call, put, follow, syntheticATM, segment, enabled]);
  return enabled && feed?.key === key ? feed : undefined;
}
