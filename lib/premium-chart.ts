import type { PremiumInterval, Sample } from "./premium";

const daySeconds = 86400;
const minute = (time: number) => Math.floor(time / 60) * 60;
const session = (time: number) => Math.floor(time / daySeconds);

type StrikePair = Pick<Sample, "call" | "put">;

function samePair(a: StrikePair, b: StrikePair) {
  return a.call === b.call && a.put === b.put;
}

type Mean = StrikePair & { time: number; total: number; count: number };

function reflectMinute(mean: Mean, row: Sample) {
  if (!samePair(mean, row) || session(mean.time) !== session(row.time)) {
    mean.total = 0;
    mean.count = 0;
  }
  mean.time = row.time;
  mean.call = row.call;
  mean.put = row.put;
  mean.total += row.premium;
  mean.count += 1;
  return mean.total / mean.count;
}

export function premiumAverages(rows: readonly Sample[]) {
  const mean: Mean = { time: -1, call: 0, put: 0, total: 0, count: 0 };
  return new Map(rows.map((row) => [row.time, reflectMinute(mean, row)]));
}

type PremiumReference = StrikePair & { time?: number };

export function retainsPremiumAverage(
  confirmed: Sample,
  reference: PremiumReference,
  live: readonly Sample[],
) {
  if (!samePair(confirmed, reference)) return false;
  const time = reference.time ?? confirmed.time;
  if (time < confirmed.time || session(time) !== session(confirmed.time))
    return false;
  const firstUnconfirmed = minute(confirmed.time) + 60;
  if (time < firstUnconfirmed) return true;
  return !live.some(
    (row) =>
      row.time >= firstUnconfirmed &&
      row.time <= time &&
      !samePair(row, reference),
  );
}

export function averagePremium(
  rows: readonly Sample[],
  pair?: PremiumReference,
  live: readonly Sample[] = [],
) {
  const last = rows.at(-1);
  if (!last || (pair && !retainsPremiumAverage(last, pair, live))) return;
  return premiumAverages(rows).get(last.time);
}

export type ChartBar = {
  time: number;
  start: number;
  open: number;
  high: number;
  low: number;
  close: Sample;
  confirmed?: Sample;
  provisional: boolean;
  breakBefore: boolean;
};

/**
 * Verified minute closes replace samples in their minute. A later verified
 * minute also ends the provisional tail, preserving any historical gaps.
 * A contract switch always starts a separate bar, even within one interval.
 */
export function premiumChartBars(
  confirmed: readonly Sample[],
  live: readonly Sample[],
  interval: PremiumInterval,
  sessionOpen = 9 * 3600 + 15 * 60,
): ChartBar[] {
  const last = confirmed.at(-1);
  const verifiedThrough = last ? minute(last.time) + 60 : 0;
  const liveSession = live.at(-1);
  const latestSession = liveSession ? session(liveSession.time) : -1;
  const provisional = live.filter(
    (sample) =>
      sample.time >= verifiedThrough && session(sample.time) === latestSession,
  );
  const bars: ChartBar[] = [];
  let previous: Sample | undefined;
  let bucket = 0;
  for (const [isLive, feed] of [
    [false, confirmed],
    [true, provisional],
  ] as const) {
    for (const row of feed) {
      if (!Number.isFinite(row.premium) || !Number.isFinite(row.time)) continue;
      if (previous && row.time <= previous.time) continue;
      const origin = session(row.time) * daySeconds + sessionOpen;
      const nextBucket =
        origin +
        Math.floor((row.time - origin) / (interval * 60)) * interval * 60;
      const gap =
        !previous ||
        !samePair(row, previous) ||
        session(row.time) !== session(previous.time) ||
        minute(row.time) - minute(previous.time) > 60;
      const bar = bars.at(-1);
      if (!bar || gap || nextBucket !== bucket) {
        // An ATM switch or a gap inside a bucket uses its actual timestamp.
        const time = bar && nextBucket <= bar.time ? row.time : nextBucket;
        bars.push({
          time,
          start: row.time,
          open: row.premium,
          high: row.premium,
          low: row.premium,
          close: row,
          confirmed: isLive ? undefined : row,
          provisional: isLive,
          breakBefore: gap,
        });
      } else {
        bar.close = row;
        if (isLive) bar.provisional = true;
        else bar.confirmed = row;
        bar.high = Math.max(bar.high, row.premium);
        bar.low = Math.min(bar.low, row.premium);
      }
      previous = row;
      bucket = nextBucket;
    }
  }
  return bars;
}
