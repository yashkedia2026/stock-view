import type { Expiry, History, Minute, Strike } from "./option-chain";
export type Pair = {
  expiry: string;
  call: number;
  put: number;
  follow: boolean;
};
export type Layout = Pair & {
  instrumentKey?: string;
  symbol: string;
  interval: number;
  candles: boolean;
  overlay: string;
  studies?: string;
  compare: string;
  panel?: "spot" | "oi" | "premium";
  secondInterval?: number;
};
export const premiumIntervals = [1, 3, 5, 15, 30] as const;
export type PremiumInterval = (typeof premiumIntervals)[number];

export function parsePremiumInterval(
  value: string | number | null | undefined,
) {
  return premiumIntervals.find((interval) => Number(value) === interval);
}
export function eligible(chain: Expiry) {
  return chain.strikes.filter(
    (s): s is Strike & { CE: string; PE: string } =>
      !!s.CE && !!s.PE && s.CE !== s.PE,
  );
}
export function atm(chain: Expiry, price?: number) {
  if (!price || !Number.isFinite(price) || price <= 0) return;
  return eligible(chain).reduce<
    ReturnType<typeof eligible>[number] | undefined
  >(
    (best, s) =>
      !best || Math.abs(s.strike - price) < Math.abs(best.strike - price)
        ? s
        : best,
    undefined,
  );
}
// The underlying locates a liquid seed pair. Only its parity price selects ATM.
// Never feed the selected strike back into the calculation.
export function syntheticFuture(strike: number, ce?: number, pe?: number) {
  if (!ce || !pe || ce <= 0 || pe <= 0) return;
  const price = strike + ce - pe;
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

export function quotedFuture(
  seed: ReturnType<typeof atm>,
  quotes: Prices,
  now?: number,
  maxSkew = 6,
) {
  if (!seed) return;
  const c = quotes[seed.CE],
    p = quotes[seed.PE];
  if (
    !c?.updated ||
    !p?.updated ||
    Math.floor(c.updated / 86400) !== Math.floor(p.updated / 86400) ||
    Math.abs(c.updated - p.updated) > maxSkew ||
    (now != null && (!freshQuote(c, now) || !freshQuote(p, now)))
  )
    return;
  return syntheticFuture(seed.strike, c.price, p.price);
}

export function syntheticMinutes(chain: Expiry, data: History) {
  const byId = new Map<string, Map<number, number>>();
  function price(id: string, time: number) {
    if (!byId.has(id)) {
      byId.set(
        id,
        new Map(
          (data[id] ?? []).filter((m) => m[3] !== 0).map((m) => [m[0], m[1]]),
        ),
      );
    }
    return byId.get(id)?.get(time);
  }
  const prices = new Map<number, number>();
  for (const [time, reference] of data[chain.spot ?? chain.future ?? ""] ??
    []) {
    const seed = atm(chain, reference);
    if (!seed) continue;
    const future = syntheticFuture(
      seed.strike,
      price(seed.CE, time),
      price(seed.PE, time),
    );
    if (future != null) prices.set(time, future);
  }
  return prices;
}

function index(series: Minute[] = []) {
  let volume = 0,
    value = 0;
  return new Map(
    series.map(([time, price, oi, size]) => {
      if (size !== undefined) {
        volume += size;
        value += price * size;
      } else volume = NaN;
      return [
        time,
        { price, oi, size, vwap: volume ? value / volume : undefined },
      ] as const;
    }),
  );
}
export function join(chain: Expiry, pair: Pair, data: History, vix?: string) {
  if (chain.date !== pair.expiry) return [];
  const byId = Object.fromEntries(
    Object.entries(data).map(([key, series]) => [key, index(series)]),
  );
  const references = syntheticMinutes(chain, data);
  const strikes = new Map(chain.strikes.map((s) => [s.strike, s]));
  let previous:
    { time: number; call: number; put: number; oi: number } | undefined;
  const times = new Set(
    Object.values(data).flatMap((series) => series.map((p) => p[0])),
  );
  return [...times]
    .sort((a, b) => a - b)
    .flatMap((time) => {
      const spot = byId[chain.spot ?? ""]?.get(time)?.price;
      const atmReference = references.get(time);
      const moving = pair.follow ? atm(chain, atmReference) : undefined;
      const c = pair.follow ? moving : strikes.get(pair.call),
        p = pair.follow ? moving : strikes.get(pair.put);
      if (!c?.CE || !p?.PE) return [];
      const ce = byId[c.CE]?.get(time),
        pe = byId[p.PE]?.get(time);
      if (
        !ce ||
        !pe ||
        ce.size === 0 ||
        pe.size === 0 ||
        !(ce.price > 0 && pe.price > 0)
      )
        return [];
      const oi = ce.oi != null && pe.oi != null ? ce.oi + pe.oi : undefined;
      const oiChange =
        oi != null &&
        previous &&
        previous.time === time - 60 &&
        previous.call === c.strike &&
        previous.put === p.strike
          ? oi - previous.oi
          : undefined;
      previous =
        oi == null ? undefined : { time, call: c.strike, put: p.strike, oi };
      return [
        {
          time,
          call: c.strike,
          put: p.strike,
          ce,
          pe,
          spot,
          premium: ce.price + pe.price,
          oi,
          oiChange,
          vwap:
            ce.vwap != null && pe.vwap != null ? ce.vwap + pe.vwap : undefined,
          atmReference,
          synthetic:
            c.strike === p.strike
              ? syntheticFuture(c.strike, ce.price, pe.price)
              : undefined,
          difference: ce.price - pe.price,
          future: byId[chain.future ?? ""]?.get(time)?.price,
          vix: byId[vix ?? ""]?.get(time)?.price,
        },
      ];
    });
}
export type Sample = ReturnType<typeof join>[number];
export const same = (a: Sample, b: Sample) =>
  a.call === b.call && a.put === b.put;
export function bars(rows: Sample[], minutes: number) {
  const result: {
    time: number;
    start: number;
    open: number;
    high: number;
    low: number;
    close: Sample;
    breakBefore: boolean;
  }[] = [];
  for (const row of rows) {
    const last = result.at(-1),
      time = Math.floor(row.time / (60 * minutes)) * 60 * minutes;
    const gap =
      !last || last.close.time + 60 !== row.time || !same(last.close, row);
    if (gap || last.time !== time)
      result.push({
        time,
        start: row.time,
        open: row.premium,
        high: row.premium,
        low: row.premium,
        close: row,
        breakBefore: gap,
      });
    else {
      last.close = row;
      last.high = Math.max(last.high, row.premium);
      last.low = Math.min(last.low, row.premium);
    }
  }
  return result;
}
export function movement(rows: Sample[], minutes: number) {
  const end = rows.at(-1),
    start = rows.at(-1 - minutes);
  if (
    !end ||
    !start ||
    !start.premium ||
    end.time - start.time !== minutes * 60 ||
    rows.slice(-1 - minutes).some((r) => !same(r, end))
  )
    return;
  const delta = end.premium - start.premium;
  return {
    start,
    end,
    delta,
    percent: (delta * 100) / start.premium,
    ce: end.ce.price - start.ce.price,
    pe: end.pe.price - start.pe.price,
  };
}

// Bind once per instrument and session. A missing reference cannot be
// replaced with the midpoint of an exchange's full strike directory.
export function fixedATM(
  chain: Expiry,
  syntheticPrice: number | undefined,
  symbol: string,
): Layout | undefined {
  const strike = atm(chain, syntheticPrice)?.strike;
  if (!strike) return;
  return {
    symbol,
    expiry: chain.date,
    call: strike,
    put: strike,
    follow: false,
    interval: 1,
    candles: false,
    overlay: chain.spot ? "spot" : "future",
    compare: "",
  };
}
export function recentMovement(rows: Sample[], minutes: number, now: number) {
  const m = movement(rows, minutes);
  if (
    !m ||
    now - m.end.time < 60 ||
    now - m.end.time > 150 ||
    !Number.isFinite(m.percent)
  )
    return;
  return m;
}

type Prices = Record<string, import("./market").Quote>;
export function liveMatch(
  chain: Expiry,
  pair: Pair,
  quotes: Prices,
  now: number,
  previous?: Sample,
): { sample?: Sample; issue?: string } {
  const c = chain.strikes.find((s) => s.strike === pair.call)?.CE;
  const p = chain.strikes.find((s) => s.strike === pair.put)?.PE;
  if (pair.expiry !== chain.date || !c || !p || c === p)
    return { issue: "Contract unavailable" };
  const ce = quotes[c],
    pe = quotes[p];
  for (const [label, q] of [
    ["CE", ce],
    ["PE", pe],
  ] as const) {
    if (!freshQuote(q, now)) return { issue: label + " delayed" };
  }
  if (Math.abs(ce.updated - pe.updated) > 6)
    return { issue: (ce.updated < pe.updated ? "CE" : "PE") + " delayed" };
  const time = Math.max(ce.updated, pe.updated);
  if (previous && time < previous.time) return { issue: "Out of order" };
  const ref = quotes[chain.spot ?? chain.future ?? ""];
  const price = freshQuote(ref, now) ? ref.price : undefined;
  const leg = (price: number) => ({
    price,
    oi: null,
    size: undefined,
    vwap: undefined,
  });
  return {
    sample: {
      time,
      call: pair.call,
      put: pair.put,
      ce: leg(ce.price),
      pe: leg(pe.price),
      spot: chain.spot ? price : undefined,
      future: chain.spot ? undefined : price,
      atmReference: quotedFuture(atm(chain, price), quotes, now),
      synthetic:
        pair.call === pair.put
          ? syntheticFuture(pair.call, ce.price, pe.price)
          : undefined,
      premium: Number((ce.price + pe.price).toFixed(8)),
      difference: ce.price - pe.price,
      oi: undefined,
      oiChange: undefined,
      vwap: undefined,
      vix: undefined,
    },
  };
}

export function freshQuote(q: Prices[string] | undefined, now: number) {
  return (
    !!q &&
    Number.isFinite(q.price) &&
    q.price > 0 &&
    now - q.updated >= -2 &&
    now - q.updated <= 15 &&
    Math.floor(now / 86400) === Math.floor(q.updated / 86400)
  );
}
