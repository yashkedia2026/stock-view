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
export type Minute = [
  time: number,
  price: number,
  oi: number | null,
  volume?: number,
];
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
  withVolume = false,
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
    const volume = fields[5]?.trim();
    points.set(time, [
      time,
      price,
      oi && /^\d+$/.test(oi) && Number.isSafeInteger(+oi) ? +oi : null,
      ...(withVolume &&
      volume &&
      /^\d+$/.test(volume) &&
      Number.isSafeInteger(+volume)
        ? ([+volume] as [number])
        : ([] as [])),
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

/** Use every reported leg independently. A missing leg contributes no known
 * payout, but unlike confirmed zero OI it makes the result an estimate. */
export function maxPainSummary(rows: ChainRow[]) {
  let puts = 0,
    calls = 0;
  let estimated = false;
  const observed: ChainRow[] = [];
  for (const row of rows) {
    const { call, put } = row;
    if (call.oi == null || put.oi == null) estimated = true;
    if (call.oi == null && put.oi == null) continue;
    observed.push(row);
    calls += call.oi ?? 0;
    puts += put.oi ?? 0;
  }
  if (!(calls + puts > 0)) return;
  // Between strikes, payout slope is ITM call OI minus ITM put OI.
  // The first nonnegative slope gives the lower strike on a flat minimum.
  let slope = -puts;
  for (const row of observed.sort((a, b) => a.strike - b.strike)) {
    slope += (row.call.oi ?? 0) + (row.put.oi ?? 0);
    if (slope >= 0) return { strike: row.strike, estimated };
  }
}

/** Strict result for callers that require complete OI. */
export function maxPain(rows: ChainRow[]) {
  const result = maxPainSummary(rows);
  return result?.estimated ? undefined : result?.strike;
}

export type Greeks = {
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
};
function normalDensity(x: number) {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}
function normalCdf(x: number) {
  const sign = x < 0 ? -1 : 1,
    z = Math.abs(x),
    t = 1 / (1 + 0.2316419 * z);
  const p =
    1 -
    normalDensity(z) *
      t *
      (0.31938153 +
        t *
          (-0.356563782 +
            t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return sign < 0 ? 1 - p : p;
}
/** European Black-Scholes (spot) or Black-76 (future). Theta is per calendar day. */
export function estimateGreeks(
  side: "call" | "put",
  spot: number,
  strike: number,
  years: number,
  ratePercent: number,
  volatilityPercent: number,
  future = false,
): Greeks | undefined {
  const sigma = volatilityPercent / 100,
    rate = ratePercent / 100;
  if (
    ![spot, strike, years, sigma, rate].every(Number.isFinite) ||
    spot <= 0 ||
    strike <= 0 ||
    years <= 0 ||
    sigma <= 0
  )
    return;
  const carry = future ? 0 : rate;
  const rootT = Math.sqrt(years),
    d1 =
      (Math.log(spot / strike) + (carry + (sigma * sigma) / 2) * years) /
      (sigma * rootT),
    d2 = d1 - sigma * rootT;
  const density = normalDensity(d1),
    discount = Math.exp(-rate * years);
  const factor = future ? discount : 1;
  const sign = side === "call" ? 1 : -1;
  const delta = factor * sign * normalCdf(sign * d1);
  const gamma = (factor * density) / (spot * sigma * rootT);
  const vega = (factor * spot * density * rootT) / 100;
  const thetaAnnual =
    -(factor * spot * density * sigma) / (2 * rootT) -
    sign * rate * strike * discount * normalCdf(sign * d2) +
    (future ? rate * spot * delta : 0);
  return { delta, gamma, theta: thetaAnnual / 365, vega };
}

/** Infer annualised IV from this leg's premium, using the same model for its Greeks. */
export function impliedGreeks(
  side: "call" | "put",
  price: number | undefined,
  reference: number | undefined,
  strike: number,
  years: number,
  ratePercent: number,
  future = false,
) {
  if (
    price == null ||
    reference == null ||
    ![price, reference, strike, years, ratePercent].every(Number.isFinite) ||
    reference <= 0 ||
    strike <= 0 ||
    years <= 0 ||
    price <= 0
  )
    return;

  const discount = Math.exp((-ratePercent * years) / 100);
  const asset = future ? reference * discount : reference;
  const exercise = strike * discount;
  const sign = side === "call" ? 1 : -1;
  if (
    price <= sign * (asset - exercise) ||
    price >= (side === "call" ? asset : exercise)
  )
    return;

  // Solve for total standard deviation. The premium increases monotonically.
  const logMoneyness = Math.log(asset / exercise);
  function premium(width: number) {
    const d1 = logMoneyness / width + width / 2;
    return (
      sign *
      (asset * normalCdf(sign * d1) - exercise * normalCdf(sign * (d1 - width)))
    );
  }
  let low = 0,
    high = 1;
  while (high < 32 && premium(high) < price) high *= 2;
  for (let i = 0; i < 48; i++) {
    const mid = (low + high) / 2;
    if (premium(mid) < price) low = mid;
    else high = mid;
  }
  if (Math.abs(premium(high) - price) > 1e-7 * Math.max(1, price)) return;
  const iv = (100 * high) / Math.sqrt(years);
  const greeks = estimateGreeks(
    side,
    reference,
    strike,
    years,
    ratePercent,
    iv,
    future,
  );
  if (greeks && Object.values(greeks).every(Number.isFinite))
    return { iv, ...greeks };
}
