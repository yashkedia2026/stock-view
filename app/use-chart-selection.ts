import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { matchesUnderlying } from "../lib/chart-selection";
import { derivativesFor, expired, type Instrument } from "../lib/market";
import type { Expiry } from "../lib/option-chain";

export async function optionsUnderlying(item: Instrument, signal: AbortSignal) {
  if (item.unavailable || expired(item)) return;
  const segment = derivativesFor(item.segment);
  let reference = item;
  if (item.kind === "CE" || item.kind === "PE" || item.kind === "FUT") {
    const candidates = await market<Instrument[]>(
      "search",
      { options: "1", q: item.symbol, exchange: segment.slice(0, 3) },
      signal,
    );
    reference =
      candidates.find((i) => i.key === item.key) ??
      candidates.find((i) => matchesUnderlying(item, i, segment)) ??
      item;
    if (reference === item && item.kind !== "FUT") return;
  }
  const chains = await market<Expiry[]>(
    "chain",
    { segment, symbol: reference.symbol, key: reference.key },
    signal,
  );
  if (chains.some((e) => e.strikes.some((strike) => strike.CE && strike.PE)))
    return reference;
}

export function useOptionsSelection(
  enabled: boolean,
  desired: Instrument,
  remembered?: Instrument,
) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    item?: Instrument;
    failed?: boolean;
  }>();
  const key = desired.key + ":" + attempt;
  useEffect(() => {
    if (!enabled || remembered) return;
    const controller = new AbortController();
    const { signal } = controller;
    optionsUnderlying(desired, signal)
      .then((item) => {
        if (!signal.aborted) setResult({ key, item });
      })
      .catch(() => {
        if (!signal.aborted) setResult({ key, failed: true });
      });
    return () => controller.abort();
  }, [enabled, desired, key, remembered]);
  return {
    item: remembered ?? (result?.key === key ? result.item : undefined),
    loading: enabled && !remembered && result?.key !== key,
    failed: result?.key === key && result.failed,
    retry: () => retry((n) => n + 1),
  };
}
