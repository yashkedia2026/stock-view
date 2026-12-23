import type { Instrument, Quote } from "./market";

export const baskets = {
  NIFTY: { name: "NIFTY 50", file: "ind_nifty50list.csv", size: 50 },
  BANKNIFTY: { name: "NIFTY BANK", file: "ind_niftybanklist.csv", size: 14 },
} as const;
export type Basket = keyof typeof baskets;
export type VolumePoint = [time: number, shares: number];
export type MinutePage = {
  points: VolumePoint[];
  done: number;
  total: number;
  through: number;
  roster: string;
};
export type SessionTotal = { shares: number; asOf: number };
export const batchSize = 4;
export const recentLimit = 30;
export const sessionOpen = 33300,
  sessionClose = 55800;

export function indexBasket(item: Instrument): Basket | undefined {
  if (
    item.segment === "NSECM" &&
    item.kind === "INDEX" &&
    Object.hasOwn(baskets, item.symbol)
  )
    return item.symbol as Basket;
}

function clean(value: string) {
  return value.trim().replace(/^"|"$/g, "").trim();
}

// Only the three trailing columns matter. Company names may contain commas.
export function readMembers(csv: string, symbol: Basket) {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  if (
    header.split(",").slice(-3).map(clean).join(",").toUpperCase() !==
    "SYMBOL,SERIES,ISIN CODE"
  )
    throw Error("Invalid index file");
  const members = rows.map((row) => {
    const [ticker, series, isin] = row.split(",").slice(-3).map(clean);
    if (!ticker || series !== "EQ" || !/^IN[A-Z0-9]{10}$/.test(isin))
      throw Error("Invalid member");
    return { ticker, isin };
  });
  const size = baskets[symbol].size;
  if (
    members.length !== size ||
    new Set(members.map((m) => m.ticker)).size !== size ||
    new Set(members.map((m) => m.isin)).size !== size
  )
    throw Error("Incomplete member list");
  return members;
}

export function memberKeys(
  members: ReturnType<typeof readMembers>,
  directory: Instrument[],
) {
  const keys = members.map(({ ticker, isin }) => {
    const matches = directory.filter(
      (i) =>
        i.segment === "NSECM" &&
        i.kind === "EQ" &&
        i.series === "EQ" &&
        i.symbol === ticker &&
        (!i.isin || i.isin === isin),
    );
    if (matches.length !== 1) throw Error("Unresolved index member");
    return matches[0].key;
  });
  if (!keys.length || new Set(keys).size !== keys.length)
    throw Error("Duplicate member");
  return keys.sort();
}

export function validShares(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

export function sessionTotal(
  keys: string[],
  quotes: Record<string, Quote>,
  day: number,
  now: number,
): SessionTotal {
  let shares = 0,
    asOf = now;
  for (const key of keys) {
    const q = quotes[key];
    if (
      !q ||
      !validShares(q.volume) ||
      !Number.isFinite(q.updated) ||
      q.updated < day + sessionOpen ||
      q.updated >= day + 86400 ||
      q.updated > now + 60 ||
      q.updated < Math.min(now, day + sessionClose) - 120
    )
      throw Error("Missing session quote");
    shares += q.volume;
    asOf = Math.min(q.updated, asOf);
  }
  if (!keys.length || !validShares(shares)) throw Error("Invalid total");
  return { shares, asOf };
}

// An absent observation is not zero. Intersect both across stocks on the
// server and across response pages in the browser, always by IST timestamp.
export function sumMatching(series: VolumePoint[][]): VolumePoint[] {
  const sums = new Map<number, number>();
  for (const [index, points] of series.entries()) {
    const seen = new Set<number>();
    for (const [time, shares] of points) {
      if (seen.has(time)) throw Error("Duplicate volume timestamp");
      seen.add(time);
      if (!validShares(shares)) sums.delete(time);
      else if (!index || sums.has(time))
        sums.set(time, (sums.get(time) ?? 0) + shares);
    }
    for (const time of sums.keys()) if (!seen.has(time)) sums.delete(time);
  }
  return [...sums].filter(([, v]) => validShares(v)).sort(([a], [b]) => a - b);
}

export function minuteVolumes(pages: MinutePage[], day: number, step: number) {
  const first = pages[0];
  if (
    !first ||
    !Number.isSafeInteger(step) ||
    step <= 0 ||
    step % 60 ||
    pages.length !== Math.ceil(first.total / batchSize) ||
    pages.at(-1)?.done !== first.total ||
    pages.some(
      (p, i) =>
        p.total !== first.total ||
        p.roster !== first.roster ||
        p.done !== Math.min((i + 1) * batchSize, p.total),
    )
  )
    throw Error("Incomplete index pages");
  const through = Math.min(...pages.map((p) => p.through));
  if (
    !Number.isFinite(through) ||
    through < day + sessionOpen ||
    through > day + sessionClose
  )
    throw Error("Mismatched session");
  const minutes = new Map(sumMatching(pages.map((p) => p.points)));
  const points = new Map<number, number>();
  const close = day + sessionClose;
  for (let t = day + sessionOpen; t < close; t += step) {
    const end = Math.min(t + step, close);
    if (end > through) break;
    let shares = 0;
    for (let m = t; m < end; m += 60) shares += minutes.get(m) ?? NaN;
    if (validShares(shares)) points.set(t, shares);
  }
  return { points, through };
}

// Use the index's own daily candles as the trading calendar. A gap in
// published shares invalidates that whole week/month/year, even across pages.
export function dailyVolumes(
  sessions: number[],
  totals: Map<number, number>,
  bucket: (t: number) => number,
) {
  const points = new Map<number, number>();
  const seen = new Set<number>();
  for (const time of sessions) {
    if (!Number.isFinite(time) || seen.has(time))
      throw Error("Invalid index calendar");
    seen.add(time);
    const key = bucket(time);
    const shares = totals.get(time);
    points.set(
      key,
      (points.get(key) ?? 0) +
        (shares != null && validShares(shares) ? shares : NaN),
    );
  }
  return points;
}

export function mergeSession(
  history: Map<number, number>,
  today: number,
  period: number,
  coveredFrom: number | undefined,
  sessionShares?: number,
) {
  const points = new Map(history);
  const base =
    points.get(period) ??
    (period === today || (coveredFrom != null && coveredFrom <= period)
      ? 0
      : NaN);
  points.set(period, base + (sessionShares ?? NaN));
  return points;
}

const months = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
function archiveDate(value: unknown) {
  const match = String(value)
    .trim()
    .toUpperCase()
    .match(/^(\d{1,2})[-/](\d{2}|[A-Z]{3})[-/](\d{4})$/);
  if (!match) return NaN;
  const month = Number(match[2]) || months.indexOf(match[2]) + 1;
  const date = new Date(Date.UTC(+match[3], month - 1, +match[1]));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === +match[1]
    ? date.getTime() / 1000
    : NaN;
}

function traded(value: unknown) {
  const raw = String(value).trim();
  if (!/^\d+(?:\.0+)?$/.test(raw) || !validShares(+raw) || !+raw) return NaN;
  return +raw;
}

// Historical NSE turnover records include both share count and monetary
// turnover. Never substitute the latter, or infer membership from today's list.
export function archiveVolumes(
  records: unknown,
  symbol: Basket,
  from: number,
  to: number,
): VolumePoint[] {
  if (!Array.isArray(records)) return [];
  const points = new Map<number, number>();
  for (const row of records) {
    if (!row || typeof row !== "object") continue;
    const entries = Object.entries(row);
    const field = (pattern: RegExp) =>
      entries.find(([key]) => pattern.test(key))?.[1];
    const name = field(/(?:^|_)INDEX_NAME$/i);
    if (name && String(name).trim().toUpperCase() !== baskets[symbol].name)
      continue;
    const date = archiveDate(field(/(?:^|_)(?:TIMESTAMP|DATE)$/i));
    const shares = traded(
      field(
        /(?:^|_)(?:(?:TRD|TRADED)_(?:QTY|QUANTITY)|SHARES_TRADED|VOLUME)$/i,
      ),
    );
    if (!(date >= from && date <= to) || !Number.isFinite(shares)) continue;
    if (points.has(date)) throw Error("Duplicate NSE volume");
    points.set(date, shares);
  }
  return [...points];
}

export function closingVolumes(csv: string, time: number) {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const cols = header.split(",").map((c) => clean(c).toUpperCase());
  for (const required of ["INDEX NAME", "INDEX DATE", "VOLUME"])
    if (!cols.includes(required)) throw Error("Invalid index close file");
  const totals: Partial<Record<Basket, number>> = {};
  for (const row of rows) {
    const fields = row.split(",").map(clean);
    const name = fields[cols.indexOf("INDEX NAME")]?.toUpperCase();
    const symbol = (Object.keys(baskets) as Basket[]).find(
      (s) => baskets[s].name === name,
    );
    if (!symbol || archiveDate(fields[cols.indexOf("INDEX DATE")]) !== time)
      continue;
    const volume = traded(fields[cols.indexOf("VOLUME")]);
    if (Number.isFinite(volume)) {
      if (totals[symbol] != null) throw Error("Duplicate index close");
      totals[symbol] = volume;
    }
  }
  if (!Object.keys(totals).length) throw Error("Invalid index close file");
  return totals;
}
