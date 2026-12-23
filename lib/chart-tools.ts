import type { Bar } from "./market";

export type Anchor = { time: number; price: number };
export type DrawingKind = "Trendline" | "Horizontal level" | "Rectangle" | "Note" | "Fibonacci";
export type Drawing = {
  id: string;
  kind: DrawingKind;
  start: Anchor;
  end?: Anchor;
  text?: string;
};

export type ChartAlert = {
  id: string;
  interval: string;
  source: "price" | "relative-volume" | "study";
  studyId?: string;
  trace?: string;
  level: number;
  direction: "above" | "below" | "either";
};

export function crossedLevel(
  previous: number,
  current: number,
  level: number,
  direction: ChartAlert["direction"],
) {
  if (![previous, current, level].every(Number.isFinite)) return false;
  return (
    (direction !== "below" && previous < level && current >= level) ||
    (direction !== "above" && previous > level && current <= level)
  );
}

export function relativeVolume(bars: Bar[], length = 20): number[] {
  let sum = 0;
  let valid = 0;
  const usable = (volume: number) => Number.isFinite(volume) && volume >= 0;
  return bars.map(({ volume }, index) => {
    const value = valid === length && sum > 0 && usable(volume)
      ? (volume * length) / sum
      : NaN;
    if (usable(volume)) {
      sum += volume;
      valid++;
    }
    const leaving = bars[index - length]?.volume;
    if (usable(leaving)) {
      sum -= leaving;
      valid--;
    }
    return value;
  });
}

type ProfileBin = { low: number; high: number; volume: number };
export function volumeProfile(
  bars: Bar[],
  first: number,
  last: number,
  binCount = 24,
  allowZero = false,
) {
  const from = Math.min(first, last);
  const to = Math.max(first, last);
  let low = Infinity;
  let high = -Infinity;
  let total = 0;
  let missing = 0;
  const usable = bars.filter((bar) => {
    if (bar.time < from || bar.time > to) return false;
    if (
      !Number.isFinite(bar.volume) ||
      bar.volume < 0 ||
      (!allowZero && bar.volume === 0) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.high) ||
      bar.high < bar.low
    ) {
      missing++;
      return false;
    }
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
    total += bar.volume;
    return true;
  });
  if (!usable.length || !(total > 0)) return undefined;

  // The feed exposes OHLCV. Distribute each candle's volume uniformly over its price range.
  const count = low === high ? 1 : Math.max(1, Math.trunc(binCount));
  const step = (high - low) / count;
  const bins: ProfileBin[] = Array.from({ length: count }, (_, index) => ({
    low: low + index * step,
    high: low + (index + 1) * step,
    volume: 0,
  }));
  const indexOf = (price: number) =>
    step ? Math.min(count - 1, Math.floor((price - low) / step)) : 0;
  for (const bar of usable) {
    const start = indexOf(bar.low);
    const end = indexOf(bar.high);
    if (start === end || bar.high === bar.low) {
      bins[start].volume += bar.volume;
      continue;
    }
    for (let index = start; index <= end; index++) {
      const bin = bins[index];
      const overlap = Math.max(0, Math.min(bin.high, bar.high) - Math.max(bin.low, bar.low));
      bin.volume += bar.volume * overlap / (bar.high - bar.low);
    }
  }
  const pointOfControl = bins.reduce(
    (best, bin, index) => bin.volume > bins[best].volume ? index : best,
    0,
  );
  let bottom = pointOfControl;
  let top = pointOfControl;
  let covered = bins[pointOfControl].volume;
  while (covered < total * 0.7 && (bottom > 0 || top < bins.length - 1)) {
    const below = bins[bottom - 1]?.volume ?? -1;
    const above = bins[top + 1]?.volume ?? -1;
    covered += below >= above ? bins[--bottom].volume : bins[++top].volume;
  }
  return {
    bins,
    missing,
    total,
    pointOfControl,
    poc: (bins[pointOfControl].low + bins[pointOfControl].high) / 2,
    valueLow: bins[bottom].low,
    valueHigh: bins[top].high,
    bottom,
    top,
  };
}

export function relativeStrength(bars: Bar[], benchmark: Bar[]) {
  const prices = new Map(benchmark.map(({ time, close }) => [time, close]));
  let base: number | undefined;
  return bars.map(({ time, close }) => {
    const other = prices.get(time);
    if (!other || other <= 0 || close <= 0 || !Number.isFinite(close / other))
      return { time };
    const ratio = close / other;
    base ??= ratio;
    return { time, value: (100 * ratio) / base };
  });
}
