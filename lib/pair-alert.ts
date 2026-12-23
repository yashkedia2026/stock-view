import type { Sample } from "./premium";

export type PairRule = {
  id: string;
  source: "Premium" | "CE" | "PE";
  mode: "Above" | "Below" | "Rise" | "Fall";
  threshold: number;
  minutes: number;
  percent: boolean;
  repeat: boolean;
  enabled: boolean;
  sound: boolean;
  note: string;
};

export function alertReading(rule: PairRule, samples: Sample[]) {
  const end = samples.at(-1);
  if (!end) return;
  const level = rule.mode === "Above" || rule.mode === "Below";
  const cutoff = end.time - rule.minutes * 60;
  const base = level
    ? samples.at(-2)
    : samples.findLast((s) => s.time <= cutoff);
  if (
    !base ||
    (!level && cutoff - base.time > 6) ||
    base.call !== end.call ||
    base.put !== end.put
  )
    return;
  const price = (s: Sample) =>
    rule.source === "Premium"
      ? s.premium
      : rule.source === "CE"
        ? s.ce.price
        : s.pe.price;
  const start = price(base),
    delta = price(end) - start;
  if (!(start > 0 && rule.threshold > 0)) return;
  const value = level
    ? price(end)
    : rule.percent
      ? (delta * 100) / start
      : delta;
  const hit = (v: number) =>
    rule.mode === "Above"
      ? v >= rule.threshold
      : rule.mode === "Below"
        ? v <= rule.threshold
        : rule.mode === "Rise"
          ? v >= rule.threshold
          : v <= -rule.threshold;
  return {
    base,
    end,
    hit: hit(value),
    previous: level ? hit(start) : undefined,
    value,
  };
}

// A gap, hidden tab or contract change starts a new observation window.
export function recordSample(samples: Sample[], sample: Sample) {
  const last = samples.at(-1);
  if (
    last &&
    (last.call !== sample.call ||
      last.put !== sample.put ||
      sample.time - last.time > 9)
  )
    samples.length = 0;
  if (sample.time <= (samples.at(-1)?.time ?? 0)) return false;
  samples.push(sample);
  while (samples[0].time < sample.time - 375 * 60 - 6) samples.shift();
  return true;
}
