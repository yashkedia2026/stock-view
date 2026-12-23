import type { Bar, Interval } from "./market";

export const catalogue = {
  EMA: ["Exponential Moving Average", "Trend", "#598bff"],
  SMA: ["Simple Moving Average", "Trend", "#9980ff"],
  RSI: ["Relative Strength Index", "Momentum", "#a378f4"],
  VWAP: ["Volume Weighted Average Price", "Volume", "#da9424"],
  Supertrend: ["Supertrend", "Trend", "#18b994"],
  MACD: ["Moving Average Convergence Divergence", "Momentum", "#498aff"],
  BB: ["Bollinger Bands", "Volatility", "#5684ef"],
  Volume: ["Volume with Moving Average", "Volume", "#e7a044"],
  Pivots: ["Pivot Points", "Levels", "#e39824"],
  CPR: ["Central Pivot Range", "Levels", "#8275ed"],
  Previous: ["Previous Day High, Low & Close", "Levels", "#bc88ea"],
  ORB: ["Opening Range Breakout", "Levels", "#109fcb"],
  ATR: ["Average True Range", "Volatility", "#de8750"],
  ADX: ["Average Directional Index", "Trend", "#5494ef"],
  Fib: ["Fibonacci Retracement", "Levels", "#758cff"],
  Stochastic: ["Stochastic Oscillator", "Momentum", "#42b8a8"],
  CCI: ["Commodity Channel Index", "Momentum", "#e48b48"],
  WilliamsR: ["Williams %R", "Momentum", "#ba76db"],
  ROC: ["Rate of Change", "Momentum", "#62a0dc"],
  WMA: ["Weighted Moving Average", "Trend", "#e3ac42"],
  HMA: ["Hull Moving Average", "Trend", "#e17c68"],
  Donchian: ["Donchian Channels", "Volatility", "#46a8c4"],
  StochRSI: ["Stochastic RSI", "Momentum", "#42b8a8"],
  Ichimoku: ["Ichimoku Cloud", "Trend", "#6291df"],
  SAR: ["Parabolic SAR", "Trend", "#dc7848"],
  Keltner: ["Keltner Channels", "Volatility", "#46a8c4"],
  OBV: ["On-Balance Volume", "Volume", "#d18a42"],
  MFI: ["Money Flow Index", "Volume", "#42a890"],
  CMF: ["Chaikin Money Flow", "Volume", "#9879de"],
  RelVolume: ["Relative Volume", "Volume", "#df9a42"],
  AnchoredVWAP: ["Anchored VWAP", "Volume", "#da9424"],
} as const;
export type Kind = keyof typeof catalogue;
export const kinds = Object.keys(catalogue) as Kind[];
export type Study = {
  id: string;
  kind: Kind;
  color: string;
  width: 1 | 2 | 3 | 4;
  hidden?: boolean;
  excluded?: Interval[];
  disabled?: string[];
  colors?: Record<string, string>;
  lineStyle?: 0 | 1 | 2;
  source?: "close" | "open" | "high" | "low" | "hlc3";
  resolution?: "Chart" | "Daily" | "Weekly" | "Monthly";
  upper?: number;
  lower?: number;
  fill?: boolean;
  smoothing?: "Off" | "SMA" | "EMA";
  smoothLength?: number;
  overlay?: boolean;
  futures?: boolean;
  opacity?: number;
  pivotType?: "Traditional" | "Classic" | "Fibonacci" | "Camarilla";
  autoscale?: boolean;
  left?: boolean;
  extend?: boolean;
  length: number;
  slow: number;
  signal: number;
  factor: number;
  timeframe: "Auto" | "Daily" | "Weekly" | "Monthly" | "Yearly";
  levels: number;
  history: number;
  labels: boolean;
  reverse?: boolean;
  instrument?: string;
  start?: number;
  end?: number;
};
export type Template = { name: string; studies: Study[] };
export type IndicatorSettings = {
  studies: Study[];
  favourites: Kind[];
  templates: Template[];
  sizes?: Record<string, number>;
  compact?: boolean;
  watchWidth?: number;
};
export function study(kind: Kind, id: string, length?: number): Study {
  const lengths: Partial<Record<Kind, number>> = {
    EMA: 9,
    Ichimoku: 9,
    SMA: 20,
    Supertrend: 10,
    MACD: 12,
    BB: 20,
    Volume: 20,
    ORB: 15,
    Fib: 100,
  };
  return {
    kind,
    id,
    color: catalogue[kind][2],
    width: catalogue[kind][1] === "Levels" ? 1 : 2,
    length: length ?? lengths[kind] ?? 14,
    slow: kind === "Stochastic" || kind === "StochRSI" ? 3 : 26,
    signal: 9,
    factor:
      kind === "SAR"
        ? 0.02
        : kind === "BB" || kind === "AnchoredVWAP" || kind === "Keltner"
          ? 2
          : 3,
    timeframe: "Auto",
    history: kind === "Pivots" ? 1 : 15,
    levels: 2,
    labels: true,
  };
}
export const defaults: IndicatorSettings = {
  studies: [study("Volume", "volume")],
  favourites: [],
  templates: [],
};
export const presets: Template[] = [
  {
    name: "Intraday",
    studies: [
      study("VWAP", "v"),
      study("Supertrend", "s"),
      study("CPR", "c"),
      study("Previous", "p"),
    ],
  },
  {
    name: "Swing trading",
    studies: [
      study("EMA", "fast", 20),
      { ...study("EMA", "slow", 50), color: "#e39824" },
      study("RSI", "r"),
      study("MACD", "m"),
      study("Volume", "v"),
    ],
  },
  {
    name: "Scalping",
    studies: [
      study("EMA", "fast"),
      { ...study("EMA", "slow", 21), color: "#bc88ea" },
      study("VWAP", "w"),
      study("RSI", "r"),
      study("Volume", "v"),
    ],
  },
  {
    name: "Opening range",
    studies: [
      study("ORB", "o"),
      study("Previous", "p"),
      study("ATR", "a"),
      study("Volume", "v"),
    ],
  },
  {
    name: "Positional",
    studies: [
      study("SMA", "s", 50),
      { ...study("SMA", "l", 200), color: "#e39824" },
      study("RSI", "r"),
      study("Volume", "v"),
    ],
  },
  {
    name: "Commodities",
    studies: [
      study("EMA", "fast"),
      { ...study("EMA", "slow", 21), color: "#bc88ea" },
      study("Supertrend", "s"),
      study("ATR", "a"),
    ],
  },
];
export function studyName(s: Study) {
  switch (s.kind) {
    case "VWAP":
      return "Session VWAP";
    case "Pivots":
      return "Pivots · " + s.timeframe;
    case "Previous":
      return "Prev H/L/C";
    case "CPR":
      return "Daily CPR";
    case "Fib":
      return s.start != null ? "Fib · Manual" : "Fib " + s.length;
    case "MACD":
      return "MACD " + [s.length, s.slow, s.signal].join("/");
    case "ORB":
      return "ORB " + s.length + "m";
    case "Supertrend":
    case "BB":
      return s.kind + " " + s.length + " × " + s.factor;
    case "Volume":
      return "Vol MA " + s.length;
    default:
      return s.kind + " " + s.length;
  }
}
export function needsDaily(kind: Kind) {
  return ["Previous", "Pivots", "CPR"].includes(kind);
}
export function needsWarmup(kind: Kind) {
  return !needsDaily(kind) && kind !== "ORB" && kind !== "VWAP";
}

type Values = number[];
export type Trace = {
  name: string;
  values: Values;
  color: string;
  histogram?: boolean;
  colors?: string[];
  level?: boolean;
  steps?: boolean;
  guides?: number[];
  breaks?: number[];
};
export type Result = {
  study: Study;
  traces: Trace[];
  pane: boolean;
  message?: string;
  contract?: string;
};
export type Context = {
  interval: Interval;
  instrument?: string;
  daily: Bar[];
  minutes: Bar[];
  open: number;
  now: number;
};
const day = 86400;
const session = (time: number) => Math.floor(time / day) * day;
const green = "#18b994",
  red = "#eb6076";
const blank = (n: number) => Array<number>(n).fill(NaN);

// All series stay aligned with the input candles. NaN means no observation yet.
function sma(values: Values, n: number) {
  let sum = 0,
    count = 0;
  return values.map((x, i) => {
    if (!Number.isFinite(x)) {
      count = 0;
      sum = 0;
      return NaN;
    }
    sum += x;
    if (count++ >= n) sum -= values[i - n];
    return count < n ? NaN : sum / n;
  });
}
function ema(values: Values, n: number) {
  const alpha = 2 / (n + 1);
  let last = NaN,
    count = 0;
  return values.map((x) => {
    if (!Number.isFinite(x)) return NaN;
    last = Number.isFinite(last) ? last + alpha * (x - last) : x;
    return ++count >= n ? last : NaN;
  });
}
function wilder(values: Values, n: number) {
  const out = blank(values.length);
  let count = 0,
    total = 0;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) continue;
    total = count < n ? total + values[i] : total - total / n + values[i];
    if (++count >= n) out[i] = total / n;
  }
  return out;
}
function trueRanges(bars: Bar[]) {
  return bars.map((b, i) => {
    const prev = bars[i - 1]?.close ?? b.close;
    return Math.max(b.high, prev) - Math.min(b.low, prev);
  });
}
function adx(bars: Bar[], n: number) {
  const plus = [NaN],
    minus = [NaN];
  for (let i = 1; i < bars.length; i++) {
    const high = bars[i].high - bars[i - 1].high;
    const low = bars[i - 1].low - bars[i].low;
    plus.push(high > low && high > 0 ? high : 0);
    minus.push(low > high && low > 0 ? low : 0);
  }
  const negative = wilder(minus, n);
  // The common smoothed TR denominator cancels in DX.
  return wilder(
    wilder(plus, n).map((p, i) => {
      const m = negative[i];
      return p + m === 0 ? 0 : (100 * Math.abs(p - m)) / (p + m);
    }),
    n,
  );
}
function trend(bars: Bar[], s: Study): Trace {
  const atr = wilder(trueRanges(bars), s.length);
  let upper = Infinity,
    lower = -Infinity,
    rising = false;
  const colors: string[] = [],
    breaks: number[] = [];
  const values = bars.map((b, i) => {
    if (!Number.isFinite(atr[i])) return NaN;
    const mid = (b.high + b.low) / 2,
      delta = atr[i] * s.factor;
    const prev = bars[i - 1]?.close;
    upper = prev > upper ? mid + delta : Math.min(mid + delta, upper);
    lower = prev < lower ? mid - delta : Math.max(mid - delta, lower);
    const was = rising;
    rising = rising ? b.close >= lower : b.close > upper;
    if (was !== rising) breaks.push(i - 1);
    colors[i] = rising ? s.color : red;
    return rising ? lower : upper;
  });
  return { name: "Supertrend", values, color: s.color, colors, breaks };
}

export function pivotPeriod(s: Study, interval: Interval) {
  if (s.kind !== "Pivots") return "Daily";
  if (s.timeframe !== "Auto") return s.timeframe;
  if (["1m", "3m", "5m", "15m"].includes(interval)) return "Daily";
  if (["30m", "1h"].includes(interval)) return "Weekly";
  return interval === "1D" ? "Monthly" : "Yearly";
}
function bucket(t: number, period: string) {
  const date = new Date(t * 1000);
  if (period === "Weekly")
    return session(t) - ((date.getUTCDay() + 6) % 7) * day;
  if (period === "Monthly")
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000;
  if (period === "Yearly") return Date.UTC(date.getUTCFullYear(), 0, 1) / 1000;
  return session(t);
}
export function maxLevels(type: Study["pivotType"]) {
  return type === "Fibonacci" ? 3 : type === "Classic" ? 4 : 5;
}
export function levels(s: Study, b: Bar): [string, number, string][] {
  const { high: h, low: l, close: c } = b;
  if (s.kind === "Previous")
    return [
      ["PDH", h, red],
      ["PDL", l, green],
      ["PDC", c, s.color],
    ];
  const p = (h + l + c) / 3;
  if (s.kind === "CPR") {
    const mid = (h + l) / 2,
      other = 2 * p - mid;
    return [
      ["TC", Math.max(mid, other), s.color],
      ["P", p, s.color],
      ["BC", Math.min(mid, other), s.color],
    ];
  }
  const lines: [string, number, string][] = [["P", p, s.color]];
  const d = h - l;
  for (let i = 1; i <= Math.min(s.levels, maxLevels(s.pivotType)); i++) {
    let r = i === 1 ? 2 * p - l : p + d + (i - 2) * (p - l);
    let support = i === 1 ? 2 * p - h : p - d - (i - 2) * (h - p);
    if (s.pivotType === "Classic" && i >= 2) {
      r = p + (i - 1) * d;
      support = p - (i - 1) * d;
    } else if (s.pivotType === "Fibonacci") {
      r = p + [0.382, 0.618, 1][i - 1] * d;
      support = 2 * p - r;
    } else if (s.pivotType === "Camarilla") {
      if (i === 5 && !l) break;
      r = i === 5 ? (h / l) * c : c + (1.1 * d) / [12, 6, 4, 2][i - 1];
      support = 2 * c - r;
    }
    lines.push(["R" + i, r, red], ["S" + i, support, green]);
  }
  return lines;
}
function previousLevels(s: Study, bars: Bar[], ctx: Context): Trace[] {
  const period = pivotPeriod(s, ctx.interval);
  // A level lasting one candle would disappear if every segment was disconnected.
  const steps =
    ({ Daily: "1D", Weekly: "1W", Monthly: "1M", Yearly: "1Y" } as const)[
      period
    ] === ctx.interval;
  const periods: Bar[] = [];
  for (const b of ctx.daily) {
    const time = bucket(b.time, period),
      last = periods.at(-1);
    if (last?.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
    } else periods.push({ ...b, time });
  }
  const lines: Trace[] = [];
  let previous = -1,
    active = -1;
  const first = [...new Set(bars.map((b) => bucket(b.time, period)))].slice(
    -s.history,
  )[0];
  for (let i = 0; i < bars.length; i++) {
    const time = bucket(bars[i].time, period);
    if (time < first) continue;
    while (periods[previous + 1]?.time < time) previous++;
    if (previous < 0) continue;
    if (active !== time) {
      active = time;
      if (!steps) for (const line of lines) line.breaks!.push(i - 1);
      levels(s, periods[previous]).forEach(([name, value, color], j) => {
        lines[j] ??= {
          name,
          color,
          values: blank(bars.length),
          level: true,
          steps,
          breaks: [],
        };
        lines[j].values[i] = value;
      });
    } else for (const line of lines) line.values[i] = line.values[i - 1];
  }
  return lines;
}
function openingRange(s: Study, bars: Bar[], ctx: Context) {
  const start = session(bars.at(-1)!.time) + ctx.open,
    end = start + s.length * 60;
  const minutes = ctx.minutes.filter((b) => b.time >= start && b.time < end);
  if (
    ctx.now < end ||
    minutes.length !== s.length ||
    minutes.some((b, i) => b.time !== start + i * 60)
  )
    return [];
  const high = Math.max(...minutes.map((b) => b.high)),
    low = Math.min(...minutes.map((b) => b.low));
  return [
    {
      name: "ORH",
      color: s.color,
      values: bars.map((b) => (b.time >= end ? high : NaN)),
      level: true,
    },
    {
      name: "ORL",
      color: red,
      values: bars.map((b) => (b.time >= end ? low : NaN)),
      level: true,
    },
  ];
}
function fibonacci(s: Study, bars: Bar[]): Trace[] {
  const start = Math.max(0, bars.length - s.length),
    sample = bars.slice(start);
  const hi = Math.max(...sample.map((b) => b.high)),
    lo = Math.min(...sample.map((b) => b.low));
  const up =
    sample.findIndex((b) => b.low === lo) <
    sample.findIndex((b) => b.high === hi);
  let a = s.start ?? (up ? lo : hi),
    b = s.end ?? (up ? hi : lo);
  if (s.reverse) [a, b] = [b, a];
  if (a === b) return [];
  return [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r) => ({
    name: String(+(100 * r).toFixed(1)) + "%",
    color: s.color,
    level: true,
    values: bars.map((_, i) => (i < start ? NaN : b + (a - b) * r)),
  }));
}

export function calculate(study: Study, bars: Bar[], ctx: Context): Result {
  const { kind, color, length: n } = study;
  const pane = [
    "RSI",
    "MACD",
    "ATR",
    "ADX",
    "Stochastic",
    "StochRSI",
    "CCI",
    "WilliamsR",
    "ROC",
    "OBV",
    "MFI",
    "CMF",
    "RelVolume",
  ].includes(kind);
  const traces: Trace[] = [];
  const result: Result = { study, traces, pane };
  const unavailable = (message: string) => ({ ...result, traces: [], message });
  if (!bars.length) return unavailable("Waiting for candles");
  const intraday = /[mh]$/.test(ctx.interval);
  if (!intraday && (kind === "VWAP" || kind === "ORB"))
    return unavailable("Choose an intraday interval");
  const today = session(bars.at(-1)!.time);
  if (
    [
      "VWAP",
      "Volume",
      "AnchoredVWAP",
      "OBV",
      "MFI",
      "CMF",
      "RelVolume",
    ].includes(kind) &&
    !bars.some((b) => b.volume > 0 && (!intraday || session(b.time) === today))
  )
    return unavailable("Volume unavailable");
  const source = study.source ?? "close";
  const close = bars.map((b) =>
    source === "hlc3" ? (b.high + b.low + b.close) / 3 : b[source],
  );
  const line = (
    name: string,
    values: Values,
    tint = color,
    guides?: number[],
  ) => traces.push({ name, values, color: tint, guides });
  const rollingRange = (i: number, size: number) => {
    if (i < size - 1) return [NaN, NaN];
    const window = bars.slice(i - size + 1, i + 1);
    return [
      Math.max(...window.map((b) => b.high)),
      Math.min(...window.map((b) => b.low)),
    ];
  };
  switch (kind) {
    case "EMA":
      line("EMA", ema(close, n));
      break;
    case "SMA":
      line("SMA", sma(close, n));
      break;
    case "WMA": {
      line(
        "WMA",
        close.map((_, i) =>
          i < n - 1
            ? NaN
            : close
                .slice(i - n + 1, i + 1)
                .reduce((sum, value, j) => sum + value * (j + 1), 0) /
              ((n * (n + 1)) / 2),
        ),
      );
      break;
    }
    case "HMA": {
      const half = Math.max(1, Math.floor(n / 2)),
        root = Math.max(1, Math.floor(Math.sqrt(n)));
      const weighted = (values: number[], size: number) =>
        values.map((_, i) =>
          i < size - 1
            ? NaN
            : values
                .slice(i - size + 1, i + 1)
                .reduce((sum, v, j) => sum + v * (j + 1), 0) /
              ((size * (size + 1)) / 2),
        );
      const full = weighted(close, n);
      const diff = weighted(close, half).map((v, i) => 2 * v - full[i]);
      line("HMA", weighted(diff, root));
      break;
    }
    case "Stochastic": {
      const k = close.map((v, i) => {
        const [hi, lo] = rollingRange(i, n);
        return Number.isFinite(hi) && hi !== lo
          ? (100 * (v - lo)) / (hi - lo)
          : NaN;
      });
      line("%K", k, color, [20, 50, 80]);
      line("%D", sma(k, Math.max(1, study.slow)), "#e99a36");
      break;
    }
    case "WilliamsR":
      line(
        "Williams %R",
        close.map((v, i) => {
          const [hi, lo] = rollingRange(i, n);
          return hi === lo ? NaN : (-100 * (hi - v)) / (hi - lo);
        }),
        color,
        [-80, -50, -20],
      );
      break;
    case "ROC":
      line(
        "ROC",
        close.map((v, i) =>
          i < n || !close[i - n] ? NaN : 100 * (v / close[i - n] - 1),
        ),
        color,
        [0],
      );
      break;
    case "CCI":
      line(
        "CCI",
        bars.map((_, i) => {
          if (i < n - 1) return NaN;
          const tp = bars
              .slice(i - n + 1, i + 1)
              .map((b) => (b.high + b.low + b.close) / 3),
            mean = tp.reduce((a, b) => a + b, 0) / n,
            dev = tp.reduce((a, b) => a + Math.abs(b - mean), 0) / n;
          return dev ? (tp.at(-1)! - mean) / (0.015 * dev) : 0;
        }),
        color,
        [-100, 0, 100],
      );
      break;
    case "Donchian": {
      const ranges = bars.map((_, i) => rollingRange(i, n));
      line(
        "Upper",
        ranges.map((r) => r[0]),
      );
      line(
        "Lower",
        ranges.map((r) => r[1]),
      );
      line(
        "Middle",
        ranges.map((r) => (r[0] + r[1]) / 2),
        "#e99a36",
      );
      break;
    }
    case "StochRSI": {
      const diff = close.map((v, i) => v - close[i - 1]),
        gains = wilder(
          diff.map((v) => Math.max(v, 0)),
          n,
        ),
        losses = wilder(
          diff.map((v) => Math.max(-v, 0)),
          n,
        );
      const rsi = gains.map((g, i) =>
        g + losses[i] === 0 ? 50 : (100 * g) / (g + losses[i]),
      );
      const k = rsi.map((v, i) => {
        const w = rsi
          .slice(Math.max(0, i - n + 1), i + 1)
          .filter(Number.isFinite);
        return w.length < n
          ? NaN
          : Math.max(...w) === Math.min(...w)
            ? 50
            : (100 * (v - Math.min(...w))) / (Math.max(...w) - Math.min(...w));
      });
      line("Stoch RSI", k, color, [20, 50, 80]);
      line("Signal", sma(k, Math.max(1, study.slow)), "#e99a36");
      break;
    }
    case "Ichimoku": {
      const mid = (size: number) =>
        bars.map((_, i) => {
          const [h, l] = rollingRange(i, size);
          return (h + l) / 2;
        });
      const tenkan = mid(n),
        kijun = mid(study.slow),
        spanA = tenkan.map((v, i) => (v + kijun[i]) / 2),
        spanB = mid(2 * study.slow);
      const shift = (values: number[], offset: number) =>
        bars.map((_, i) => values[i - offset] ?? NaN);
      line("Tenkan", tenkan);
      line("Kijun", kijun, "#e99a36");
      line("Senkou A", shift(spanA, study.slow), "#53b895");
      line("Senkou B", shift(spanB, study.slow), "#e36e78");
      line("Chikou", shift(close, -study.slow));
      break;
    }
    case "SAR": {
      let sar = bars[0].low,
        ep = bars[0].high,
        af = study.factor,
        risingTrend = true;
      const vals = bars.map((b, i) => {
        if (!i) return NaN;
        sar += af * (ep - sar);
        const prev = bars[i - 1],
          older = bars[Math.max(0, i - 2)];
        sar = risingTrend
          ? Math.min(sar, prev.low, older.low)
          : Math.max(sar, prev.high, older.high);
        if (risingTrend) {
          if (b.low < sar) {
            risingTrend = false;
            sar = ep;
            ep = b.low;
            af = study.factor;
          } else if (b.high > ep) {
            ep = b.high;
            af = Math.min(0.2, af + study.factor);
          }
        } else {
          if (b.high > sar) {
            risingTrend = true;
            sar = ep;
            ep = b.high;
            af = study.factor;
          } else if (b.low < ep) {
            ep = b.low;
            af = Math.min(0.2, af + study.factor);
          }
        }
        return sar;
      });
      line("SAR", vals);
      break;
    }
    case "Keltner": {
      const mid = ema(close, n),
        atr = wilder(trueRanges(bars), n);
      line("Middle", mid);
      line(
        "Upper",
        mid.map((v, i) => v + study.factor * atr[i]),
      );
      line(
        "Lower",
        mid.map((v, i) => v - study.factor * atr[i]),
      );
      break;
    }
    case "OBV": {
      let v = 0;
      line(
        "OBV",
        bars.map((b, i) => {
          if (!Number.isFinite(b.volume)) {
            v = 0;
            return NaN;
          }
          if (i && !Number.isFinite(bars[i - 1].volume)) return v;
          if (i && b.close > bars[i - 1].close) v += b.volume;
          else if (i && b.close < bars[i - 1].close) v -= b.volume;
          return v;
        }),
      );
      break;
    }
    case "MFI": {
      const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
      line(
        "MFI",
        bars.map((_, i) => {
          if (i < n) return NaN;
          let pos = 0,
            neg = 0;
          for (let j = i - n + 1; j <= i; j++) {
            const flow = tp[j] * bars[j].volume;
            if (tp[j] > tp[j - 1]) pos += flow;
            else if (tp[j] < tp[j - 1]) neg += flow;
          }
          return !Number.isFinite(pos + neg) || pos + neg === 0
            ? NaN
            : neg === 0
              ? 100
              : 100 - 100 / (1 + pos / neg);
        }),
        color,
        [20, 50, 80],
      );
      break;
    }
    case "CMF":
      line(
        "CMF",
        bars.map((_, i) => {
          if (i < n - 1) return NaN;
          let flow = 0,
            vol = 0;
          for (let j = i - n + 1; j <= i; j++) {
            const b = bars[j],
              m =
                b.high === b.low
                  ? 0
                  : (b.close - b.low - (b.high - b.close)) / (b.high - b.low);
            flow += m * b.volume;
            vol += b.volume;
          }
          return vol ? flow / vol : NaN;
        }),
        color,
        [-0.05, 0, 0.05],
      );
      break;
    case "RelVolume": {
      const avg = sma(
        bars.map((b) => b.volume),
        n,
      );
      line(
        "Relative Volume",
        bars.map((b, i) => (avg[i - 1] ? b.volume / avg[i - 1] : NaN)),
        color,
        [1],
      );
      break;
    }
    case "AnchoredVWAP": {
      let pv = 0,
        vol = 0,
        p2 = 0;
      const anchor = study.start ?? bars[0].time;
      if (anchor < bars[0].time) return unavailable("Load the anchor candle");
      const deviations: number[] = [];
      const mean = bars.map((b, i) => {
        if (b.time < anchor) return NaN;
        const price = (b.high + b.low + b.close) / 3;
        pv += price * b.volume;
        p2 += price * price * b.volume;
        vol += b.volume;
        const avg = pv / vol;
        deviations[i] =
          study.factor * Math.sqrt(Math.max(0, p2 / vol - avg * avg));
        return avg;
      });
      line("Anchored VWAP", mean);
      line(
        "Upper",
        mean.map((v, i) => v + deviations[i]),
        "#53b895",
      );
      line(
        "Lower",
        mean.map((v, i) => v - deviations[i]),
        "#e36e78",
      );
      break;
    }
    case "Volume":
      line(
        "Vol MA",
        sma(
          bars.map((b) => b.volume),
          n,
        ),
      );
      break;
    case "ATR":
      line("ATR", wilder(trueRanges(bars), n));
      break;
    case "ADX":
      line("ADX", adx(bars, n), color, [25]);
      break;
    case "RSI": {
      const diff = close.map((v, i) => v - close[i - 1]);
      const losses = wilder(
        diff.map((v) => Math.max(-v, 0)),
        n,
      );
      line(
        "RSI",
        wilder(
          diff.map((v) => Math.max(v, 0)),
          n,
        ).map((gain, i) =>
          gain + losses[i] === 0 ? 50 : (100 * gain) / (gain + losses[i]),
        ),
        color,
        [study.lower ?? 30, 50, study.upper ?? 70],
      );
      if (study.smoothing && study.smoothing !== "Off") {
        line(
          "Average",
          (study.smoothing === "SMA" ? sma : ema)(
            traces[0].values,
            study.smoothLength ?? 14,
          ),
          "#e7b533",
        );
      }
      break;
    }
    case "VWAP": {
      let total = 0,
        vol = 0;
      const breaks: number[] = [];
      const values = bars.map((b, i) => {
        if (i && session(b.time) !== session(bars[i - 1].time)) {
          total = 0;
          vol = 0;
          breaks.push(i - 1);
        }
        total += ((b.high + b.low + b.close) / 3) * b.volume;
        vol += b.volume;
        return vol ? total / vol : NaN;
      });
      traces.push({ name: "VWAP", color, values, breaks });
      break;
    }
    case "Supertrend":
      traces.push(trend(bars, study));
      break;
    case "MACD": {
      const slow = ema(close, study.slow);
      const macd = ema(close, n).map((x, i) => x - slow[i]);
      const signal = ema(macd, study.signal);
      const values = macd.map((x, i) => x - signal[i]);
      traces.push({
        name: "Histogram",
        values,
        colors: values.map((v, i) =>
          v >= 0
            ? v < values[i - 1]
              ? "#88d6c6"
              : green
            : v > values[i - 1]
              ? "#f1a3ad"
              : red,
        ),
        histogram: true,
        color: green,
      });
      line("MACD", macd);
      line("Signal", signal, "#e99a36");
      break;
    }
    case "BB": {
      const mid = sma(close, n);
      const spread = mid.map((m, i) => {
        if (!Number.isFinite(m)) return NaN;
        let variance = 0;
        for (let j = i - n + 1; j <= i; j++) variance += (close[j] - m) ** 2;
        return study.factor * Math.sqrt(variance / n);
      });
      line("Basis", mid);
      line(
        "Upper",
        mid.map((x, i) => x + spread[i]),
      );
      line(
        "Lower",
        mid.map((x, i) => x - spread[i]),
      );
      break;
    }
    case "Pivots":
    case "Previous":
    case "CPR": {
      const period = pivotPeriod(study, ctx.interval);
      if (
        !intraday &&
        ["Daily", "Weekly", "Monthly", "Yearly"].indexOf(period) <
          ["1D", "1W", "1M", "1Y"].indexOf(ctx.interval)
      )
        return unavailable("Select a shorter chart interval");
      traces.push(...previousLevels(study, bars, ctx));
      break;
    }
    case "ORB":
      traces.push(...openingRange(study, bars, ctx));
      break;
    case "Fib":
      if (study.instrument && study.instrument !== ctx.instrument)
        return unavailable("Manual prices saved for another instrument");
      if (study.start == null && bars.length < n)
        return unavailable("Insufficient candles");
      traces.push(...fibonacci(study, bars));
      break;
  }
  if (
    !traces.some((t) => t.values.some(Number.isFinite)) &&
    kind !== "Volume"
  ) {
    if (kind === "ORB")
      return unavailable(
        "Waiting for complete opening minutes and next candle",
      );
    if (needsDaily(kind)) return unavailable("Previous period unavailable");
    return unavailable("Insufficient candles");
  }
  if (kind === "MACD" && bars.length < study.slow + study.signal - 1)
    return unavailable("Insufficient candles");
  return result;
}

// Map only completed higher periods to lower-interval candles.
export function resolvedStudy(s: Study, bars: Bar[], ctx: Context): Result {
  const period = s.resolution;
  const rank = ["1D", "1W", "1M", "1Y"].indexOf(ctx.interval);
  if (
    !period ||
    period === "Chart" ||
    ["Daily", "Weekly", "Monthly"].indexOf(period) === rank
  )
    return calculate(s, bars, ctx);
  if (["Daily", "Weekly", "Monthly"].indexOf(period) < rank)
    return {
      study: s,
      traces: [],
      pane: false,
      message: "Choose a shorter chart interval",
    };
  const periods: Bar[] = [];
  for (const b of ctx.daily) {
    const time = bucket(b.time, period),
      prev = periods.at(-1);
    if (prev?.time === time) {
      prev.high = Math.max(prev.high, b.high);
      prev.low = Math.min(prev.low, b.low);
      prev.close = b.close;
      prev.volume += b.volume;
    } else periods.push({ ...b, time });
  }
  const r = calculate(s, periods, ctx);
  let j = -1;
  const indices = bars.map((b) => {
    const t = bucket(b.time, period);
    while (periods[j + 1]?.time < t) j++;
    return j;
  });
  for (const t of r.traces) {
    t.values = indices.map((i) => t.values[i] ?? NaN);
    if (t.colors) t.colors = indices.map((i) => t.colors![i]);
    if (t.breaks)
      t.breaks = indices.flatMap((v, i) =>
        indices[i + 1] !== v && t.breaks!.includes(v) ? [i] : [],
      );
  }
  if (!r.traces.some((t) => t.values.some(Number.isFinite)))
    r.message = "Insufficient completed periods";
  return r;
}

export function displayTraces(result: Result, bars: Bar[]): Result {
  const { study: s } = result;
  const traces = [...result.traces];
  if (s.kind === "Volume" && traces.length) {
    const alpha = Math.round((s.opacity ?? 70) * 2.55)
      .toString(16)
      .padStart(2, "0");
    traces.unshift({
      name: "Volume",
      histogram: true,
      color: green,
      values: bars.map((b) => b.volume),
      colors: bars.map(
        (b) =>
          (b.close >= b.open
            ? (s.colors?.Up ?? green)
            : (s.colors?.Down ?? red)) + alpha,
      ),
    });
  }
  const shown = traces
    .filter((t) => !s.disabled?.includes(t.name))
    .map((t) => ({ ...t, color: s.colors?.[t.name] ?? t.color }));
  return {
    ...result,
    pane: s.kind === "Volume" ? !s.overlay : result.pane,
    traces: shown,
    message:
      traces.length && !shown.length ? "All plots hidden" : result.message,
  };
}
