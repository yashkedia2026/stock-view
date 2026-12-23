import type { Instrument } from "./market";
import type { Layout } from "./premium";

export type Perspective = "standard" | "buyer" | "seller";
export type SavedPair = {
  instrument: Instrument;
  layout: Layout;
  matched?: number;
};
export type Basket = { id: string; name: string; items: Instrument[] };

export function pairId(key: string, l: Layout) {
  return [
    key,
    l.expiry,
    l.follow ? (l.syntheticATM ? "synthetic" : "atm") : l.call + "/" + l.put,
  ].join(":");
}

export function savePair(
  pairs: SavedPair[],
  instrument: Instrument,
  layout: Layout,
  matched?: number,
) {
  const id = pairId(instrument.key, layout);
  const previous = pairs.find((p) => pairId(p.instrument.key, p.layout) === id);
  return [
    {
      instrument,
      layout: { ...layout, instrumentKey: instrument.key },
      matched: matched ?? previous?.matched,
    },
    ...pairs.filter((p) => p !== previous),
  ];
}

export function updateMatch(
  pairs: SavedPair[],
  key: string,
  l: Layout,
  time: number,
) {
  const index = pairs.findIndex(
    (p) => pairId(p.instrument.key, p.layout) === pairId(key, l),
  );
  if (index < 0 || time <= (pairs[index].matched ?? 0)) return pairs;
  return pairs.map((p, i) => (i === index ? { ...p, matched: time } : p));
}
export function toggleMember(items: Instrument[], item: Instrument) {
  return items.some((i) => i.key === item.key)
    ? items.filter((i) => i.key !== item.key)
    : [...items, item];
}
export const clockLabel = (time: number) =>
  new Date(time * 1000).toISOString().slice(11, 16);
export const shortDate = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
export function premiumTone(n: number, perspective: Perspective) {
  if (!n) return "";
  return n > 0 !== (perspective === "seller") ? "rise" : "fall";
}
