import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { nowIST, tradingHours, type Quote, type Segment } from "../lib/market";
import { minuteAt, type Expiry, type History } from "../lib/option-chain";
import {
  atm,
  freshQuote,
  quotedFuture,
  syntheticFuture,
  type Sample,
} from "../lib/premium";
import { useStrikeTable } from "./use-strike-table";

export async function loadSynthetic(
  chain: Expiry,
  reference: Quote | undefined,
  segment: Segment,
  signal: AbortSignal,
) {
  const seed = atm(chain, reference?.price);
  if (!seed || !reference?.updated) return;
  const quotes = await market<Record<string, Quote>>(
    "quotes",
    { ids: [seed.CE, seed.PE].join(",") },
    signal,
  );
  const now = nowIST();
  const live = tradingHours(segment, now);
  if (live && !freshQuote(reference, now)) return;
  if (
    Math.floor(reference.updated / 86400) !==
    Math.floor(quotes[seed.CE]?.updated / 86400)
  )
    return;
  return quotedFuture(seed, quotes, live ? now : undefined, live ? 6 : 30);
}

// A pinned pair (including a strangle) may have neither seed leg.
// Load the missing reference separately so a delay never interrupts its alerts.
export function useATMReference(
  chain: Expiry,
  segment: Segment,
  live: boolean,
  reference: number | undefined,
  sample: Sample | undefined,
  liveQuotes?: Record<string, Quote>,
) {
  const seed = atm(chain, reference);
  const hasSeed =
    seed &&
    (live
      ? liveQuotes?.[seed.CE] && liveQuotes[seed.PE]
      : sample?.atmReference != null ||
        (sample?.call === seed.strike && sample?.put === seed.strike));
  const ids = seed && !hasSeed ? [seed.CE, seed.PE].join(",") : "";
  const quotes = useStrikeTable<Record<string, Quote>>(
    "quotes",
    ids,
    !!ids,
    live,
    segment,
    5000,
  );
  const date =
    !live && sample
      ? new Date(sample.time * 1000).toISOString().slice(0, 10)
      : "";
  const [history, setHistory] = useState<{
    ids: string;
    date: string;
    data: History;
  }>();
  useEffect(() => {
    if (!ids || !date) return;
    const controller = new AbortController();
    market<History>("oi-history", { ids, date }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setHistory({ ids, date, data });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [ids, date]);

  if (live) {
    const extra = ids ? quotes?.data : undefined;
    return {
      price: quotedFuture(seed, extra ?? liveQuotes ?? {}, nowIST()),
      extra,
    };
  }
  if (!seed || !sample || hasSeed) return { price: sample?.atmReference };
  if (history?.ids !== ids || history.date !== date)
    return { price: undefined };
  const c = minuteAt(history.data[seed.CE], sample.time);
  const p = minuteAt(history.data[seed.PE], sample.time);
  return {
    price:
      c?.[3] === 0 || p?.[3] === 0
        ? undefined
        : syntheticFuture(seed.strike, c?.[1], p?.[1]),
  };
}
