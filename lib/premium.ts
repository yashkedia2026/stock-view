import type { Expiry, History, Minute } from "./option-chain";
export type Pair = {
  expiry: string;
  call: number;
  put: number;
  follow: boolean;
  syntheticATM?: boolean;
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
  return chain.strikes.filter((s) => s.CE && s.PE);
}
export function atm(chain: Expiry, spot: number) {
  return eligible(chain).reduce<(typeof chain.strikes)[number] | undefined>(
    (best, s) =>
      !best || Math.abs(s.strike - spot) < Math.abs(best.strike - spot)
        ? s
        : best,
    undefined,
  );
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
      const reference = chain.spot
        ? spot
        : byId[chain.future ?? ""]?.get(time)?.price;
      let moving = pair.follow && reference ? atm(chain, reference) : undefined;
      if (pair.follow && pair.syntheticATM && moving) {
        const c = byId[moving.CE!]?.get(time),
          p = byId[moving.PE!]?.get(time);
        moving =
          c && p && c.size !== 0 && p.size !== 0
            ? atm(chain, moving.strike + c.price - p.price)
            : undefined;
      }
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
          synthetic:
            c.strike === p.strike ? c.strike + ce.price - pe.price : undefined,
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
  price: number | undefined,
  symbol: string,
): Layout | undefined {
  if (!price || !Number.isFinite(price) || price <= 0) return;
  const strike = atm(chain, price)?.strike;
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
      synthetic:
        pair.call === pair.put ? pair.call + ce.price - pe.price : undefined,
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
