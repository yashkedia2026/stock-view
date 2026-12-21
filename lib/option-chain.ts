import type { Instrument, Quote } from "./market";
import type { InterestMap } from "./open-interest";

export type Strike = { strike: number; CE?: string; PE?: string };
export type Expiry = {
  date: string;
  spot?: string;
  future?: string;
  futureExpiry?: string;
  lotSize?: number;
  indexDerivative?: boolean;
  strikes: Strike[];
};
export type Snapshot = { interest: InterestMap; quotes: Record<string, Quote> };
export type Minute = [time: number, price: number, oi: number | null];
export type History = Record<string, Minute[]>;
export type Leg = { oi?: number; price?: number; change?: number };
export type ChainRow = { strike: number; call: Leg; put: Leg; pcr?: number };

export function optionDirectory(
  contracts: Instrument[],
  symbol: string,
  spot?: string,
): Expiry[] {
  const options = contracts.filter(
    (c) =>
      c.symbol === symbol &&
      c.expiry &&
      (c.kind === "CE" || c.kind === "PE") &&
      c.strike &&
      c.strike > 0,
  );
  const futures = contracts.filter(
    (c) => c.kind === "FUT" && c.expiry && c.instrumentType === 1,
  );
  const byDate = new Map<string, Map<number, Strike>>();
  for (const c of options) {
    const group = byDate.get(c.expiry!) ?? new Map<number, Strike>();
    const row = group.get(c.strike!) ?? { strike: c.strike! };
    if (c.kind === "CE" || c.kind === "PE") row[c.kind] = c.key;
    group.set(row.strike, row);
    byDate.set(c.expiry!, group);
  }
  return [...byDate.keys()].sort().map((date) => {
    const group = options.filter((o) => o.expiry === date);
    const first = group[0];
    const size = first.lotSize;
    const uniform =
      Number.isSafeInteger(size) &&
      Number(size) > 0 &&
      group.every((o) => o.lotSize === size);
    // MCX index options link to the index. Other MCX options link to an exact future.
    const indexSpot =
      first.segment === "MCXFO" && first.indexDerivative && first.underlyingId
        ? contracts.find(
            (c) =>
              c.kind === "INDEX" &&
              c.segment === first.segment &&
              c.symbol === symbol &&
              c.contractId === first.underlyingId,
          )
        : undefined;
    const future =
      first.segment === "MCXFO" && !first.indexDerivative
        ? futures.find(
            (f) =>
              f.segment === first.segment &&
              first.underlyingId &&
              f.contractId === first.underlyingId,
          )
        : futures
            .filter(
              (f) =>
                f.segment === first.segment &&
                f.symbol === symbol &&
                f.expiry! >= date &&
                ((first.segment !== "NSECO" && first.segment !== "MCXFO") ||
                  (!!first.underlyingId &&
                    first.underlyingId !== "-1" &&
                    f.underlyingId === first.underlyingId)),
            )
            .sort((a, b) => a.expiry!.localeCompare(b.expiry!))[0];
    return {
      date,
      spot: indexSpot?.key ?? spot,
      future: future?.key,
      futureExpiry: future?.expiry,
      lotSize: uniform ? size : undefined,
      indexDerivative: first.indexDerivative,
      strikes: [...byDate.get(date)!.values()].sort(
        (a, b) => a.strike - b.strike,
      ),
    };
  });
}

export function nearest(strikes: Strike[], price: number) {
  return strikes.reduce(
    (best, r, i) =>
      Math.abs(r.strike - price) < Math.abs(strikes[best].strike - price)
        ? i
        : best,
    0,
  );
}

export function parseMinutes(
  raw: string,
  start: number,
  end: number,
): Minute[] {
  const points = new Map<number, Minute>();
  for (const line of raw.split(",")) {
    const fields = line.split("|"),
      ts = Number(fields[0]),
      price = Number(fields[4]);
    if (
      !Number.isFinite(ts) ||
      ts < start ||
      ts > end ||
      !Number.isFinite(price) ||
      price <= 0
    )
      continue;
    const time = Math.floor(ts / 60) * 60;
    const oi = fields[6]?.trim();
    points.set(time, [
      time,
      price,
      oi && /^\d+$/.test(oi) && Number.isSafeInteger(+oi) ? +oi : null,
    ]);
  }
  return [...points.values()].sort((a, b) => a[0] - b[0]);
}

export function minuteAt(points: Minute[] | undefined, time: number) {
  // Gaps are common for thinly traded options. Do not invent a baseline.
  return points?.findLast((p) => p[0] <= time && p[0] > time - 60);
}

export function chainRows(
  strikes: Strike[],
  snapshot: Snapshot,
  history: History,
  baseline: number,
  end?: number,
): ChainRow[] {
  function read(key?: string): Leg {
    if (!key) return {};
    const before = minuteAt(history[key], baseline)?.[2];
    const point = end == null ? undefined : minuteAt(history[key], end);
    const oi =
      end == null ? snapshot.interest[key]?.value : (point?.[2] ?? undefined);
    const price = end == null ? snapshot.quotes[key]?.price : point?.[1];
    return {
      oi,
      price,
      change:
        oi != null &&
        before != null &&
        (end ?? snapshot.interest[key]?.updated) >= baseline
          ? oi - before
          : undefined,
    };
  }
  return strikes.map((r) => {
    const call = read(r.CE),
      put = read(r.PE);
    return {
      strike: r.strike,
      call,
      put,
      pcr: call.oi && put.oi != null ? put.oi / call.oi : undefined,
    };
  });
}

export function totals(rows: ChainRow[]) {
  // Never present a partial sum as a complete range PCR.
  function sum(side: "call" | "put") {
    if (!rows.length || rows.some((r) => r[side].oi == null)) return undefined;
    return rows.reduce((a, r) => a + r[side].oi!, 0);
  }
  const calls = sum("call"),
    puts = sum("put");
  return {
    calls,
    puts,
    ratio: calls && puts != null ? puts / calls : undefined,
  };
}
