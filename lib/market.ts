import type { DisplaySettings } from "./display";

export const starterSymbols = [
  "RELIANCE",
  "TCS",
  "HDFCBANK",
  "INFY",
  "ICICIBANK",
  "SBIN",
  "BHARTIARTL",
  "LT",
  "AXISBANK",
  "ITC",
];
export type CashSegment = "NSECM" | "BSECM";
export type DerivativeSegment = "NSEFO" | "BSEFO" | "MCXFO" | "NSECO";
export type Segment = CashSegment | DerivativeSegment;
export const exchanges = ["All", "NSE", "BSE", "MCX"] as const;
export type ExchangeFilter = (typeof exchanges)[number];
export function exchangeOf(segment: Segment) {
  return segment === "NSECO" ? "NSE COM" : segment.slice(0, 3);
}
export function derivativesFor(segment: Segment): DerivativeSegment {
  return segment === "NSECM"
    ? "NSEFO"
    : segment === "BSECM"
      ? "BSEFO"
      : segment;
}
export type Kind =
  | "EQ"
  | "FUT"
  | "CE"
  | "PE"
  | "INDEX"
  | "SME"
  | "BE"
  | "BZ"
  | "IT"
  | "PP"
  | "REIT"
  | "InvIT"
  | "SGB";
export function commodity(segment: Segment) {
  return segment === "MCXFO" || segment === "NSECO";
}
export function segmentOf(key: string) {
  return key.split("-")[0] as Segment;
}
export function quoteTime(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 0;
  // MCX index messages use Unix nanoseconds in UTC. Other XTS values are IST wall time.
  if (timestamp >= 1e18) return Math.floor(timestamp / 1e9) + 19800;
  if (timestamp >= 1e10) return 0;
  return timestamp < 1600000000 ? timestamp + 315532800 : timestamp;
}
export type SearchPage = {
  items: Instrument[];
  page: number;
  pages: number;
  total: number;
  partial: boolean;
};
export type Instrument = {
  key: string;
  symbol: string;
  name: string;
  segment: Segment;
  kind: Kind;
  series?: string;
  isin?: string;
  expiry?: string;
  strike?: number;
  instrumentType?: 1 | 2;
  lotSize?: number;
  indexDerivative?: boolean;
  contractId?: string;
  underlyingId?: string;
  unavailable?: boolean;
};
export type Quote = {
  price: number;
  change: number;
  previous: number;
  volume: number;
  open: number;
  high: number;
  low: number;
  updated: number;
};
export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export const intervals = {
  "1m": 60,
  "3m": 180,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "1D": "D",
  "1W": "W",
  "1M": "M",
  "1Y": "M",
} as const;
export type Interval = keyof typeof intervals;
export const ranges = ["Today", "1W", "1M", "3M", "6M", "1Y", "All"] as const;
export type RangeName = (typeof ranges)[number];
export type Workspace = {
  selection?: import("./chart-selection").ChartSelection;
  savedPairs?: import("./trading-workspace").SavedPair[];
  baskets?: import("./trading-workspace").Basket[];
  perspective?: import("./trading-workspace").Perspective;
  chartDrawings?: Record<string, import("./chart-tools").Drawing[]>;
  chartAlerts?: Record<string, import("./chart-tools").ChartAlert[]>;
  layouts?: Record<string, import("./premium").Layout>;
  display?: DisplaySettings;
  indicators?: import("./indicators").IndicatorSettings;
  list: Instrument[];
  active: Instrument;
  interval: Interval;
  range: RangeName;
};
export const day = 86400;
export const nowIST = () => Math.floor(Date.now() / 1000) + 19800;
export function expired(item: Instrument) {
  const today = new Date(nowIST() * 1000).toISOString().slice(0, 10);
  return Boolean(item.expiry && item.expiry < today);
}
export const startDay = (time: number) => Math.floor(time / day) * day;
export function periodStart(time: number, interval: Interval) {
  const date = new Date(time * 1000);
  if (interval === "1Y") return Date.UTC(date.getUTCFullYear(), 0, 1) / 1000;
  if (interval === "1M")
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000;
  if (interval === "1W")
    return startDay(time) - ((date.getUTCDay() + 6) % 7) * day;
  return startDay(time);
}
// A daily quote includes session totals. Shorter bars must keep their own OHLC and volume.
export function applyQuote(
  bars: Bar[],
  q: Quote,
  interval: Interval,
  segment: Segment,
) {
  if (!q.updated || !tradingHours(segment, q.updated)) return bars;
  const step = intervals[interval];
  const base = startDay(q.updated) + (commodity(segment) ? 32400 : 33300);
  const time =
    typeof step === "number"
      ? base + Math.floor((q.updated - base) / step) * step
      : periodStart(q.updated, interval);
  const last = bars.at(-1);
  if (last && last.time > time) return bars;
  const same = last?.time === time ? last : undefined;
  const daily = interval === "1D";
  const open = (daily && q.open > 0 ? q.open : same?.open) ?? q.price;
  const bar = {
    time,
    open,
    close: q.price,
    high: Math.max(
      open,
      q.price,
      daily && q.high > 0 ? q.high : (same?.high ?? q.price),
    ),
    low: Math.min(
      open,
      q.price,
      daily && q.low > 0 ? q.low : (same?.low ?? q.price),
    ),
    volume: daily && q.volume >= 0 ? q.volume : (same?.volume ?? 0),
  };
  return same ? [...bars.slice(0, -1), bar] : [...bars, bar];
}
export function aggregate(bars: Bar[], bucket: (t: number) => number) {
  const merged: Bar[] = [];
  for (const bar of bars) {
    const time = bucket(bar.time);
    const prev = merged.at(-1);
    if (prev && prev.time === time) {
      prev.high = Math.max(prev.high, bar.high);
      prev.low = Math.min(prev.low, bar.low);
      prev.close = bar.close;
      prev.volume += bar.volume;
    } else merged.push({ ...bar, time });
  }
  return merged;
}
export function tradingHours(segment: Segment, now = nowIST()) {
  const weekday = new Date(now * 1000).getUTCDay();
  const seconds = now % day;
  return (
    weekday > 0 &&
    weekday < 6 &&
    (commodity(segment)
      ? seconds >= 9 * 3600 && seconds < 23 * 3600 + 55 * 60
      : seconds >= 9 * 3600 + 900 && seconds < 15 * 3600 + 1800)
  );
}
export const money = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
export const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
export function description(item: Instrument) {
  if (!item.expiry)
    return item.series && item.series !== "EQ" && item.series !== item.kind
      ? item.series + " · " + item.name
      : item.name;
  const expiry = new Date(item.expiry).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
  return [expiry, item.strike, item.kind].filter(Boolean).join(" ");
}
export function rangeFor(interval: Interval): RangeName {
  if (typeof intervals[interval] === "number") return "Today";
  return interval === "1D" ? "6M" : "All";
}
export function visibleStart(end: number, range: RangeName) {
  const date = new Date(startDay(end) * 1000);
  if (range === "All") return 0;
  if (range === "1W") return startDay(end) - 6 * day;
  if (range === "Today") return startDay(end);
  const months = range === "1Y" ? 12 : parseInt(range);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.getTime() / 1000;
}
