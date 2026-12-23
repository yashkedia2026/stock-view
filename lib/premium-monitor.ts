import type { History } from "./option-chain";

export const monitorBatchLimit = 10;
export type MonitorPair = {
  id: string;
  symbol: string;
  expiry: string;
  strike: number;
  callKey: string;
  putKey: string;
  points: number;
  percent: number;
};
const keyPattern = /^(NSEFO|BSEFO|MCXFO)-\d{1,12}$/;

export function monitorConfig(raw: string | undefined): MonitorPair[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("Invalid monitor config JSON");
  }
  if (!Array.isArray(data) || data.length > monitorBatchLimit)
    throw Error("Monitor config must contain at most 10 pairs");
  const ids = new Set<string>();
  return data.map((item): MonitorPair => {
    if (!item || typeof item !== "object") throw Error("Invalid monitor pair");
    const p = item as Record<string, unknown>;
    const pair = p as unknown as MonitorPair;
    if (
      typeof pair.id !== "string" ||
      !/^[a-zA-Z0-9_-]{1,48}$/.test(pair.id) ||
      ids.has(pair.id) ||
      typeof pair.symbol !== "string" ||
      !/^[A-Z0-9._-]{1,24}$/.test(pair.symbol) ||
      typeof pair.expiry !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(pair.expiry) ||
      !Number.isFinite(pair.strike) ||
      pair.strike <= 0 ||
      typeof pair.callKey !== "string" ||
      typeof pair.putKey !== "string" ||
      !keyPattern.test(String(pair.callKey)) ||
      !keyPattern.test(String(pair.putKey)) ||
      pair.callKey === pair.putKey ||
      !Number.isFinite(pair.points) ||
      pair.points <= 0 ||
      !Number.isFinite(pair.percent) ||
      pair.percent <= 0 ||
      pair.percent > 100
    )
      throw Error("Invalid monitor pair fields");
    const expiry = new Date(pair.expiry + "T00:00:00Z");
    if (
      !Number.isFinite(expiry.getTime()) ||
      expiry.toISOString().slice(0, 10) !== pair.expiry
    )
      throw Error("Invalid monitor expiry");
    ids.add(pair.id);
    return pair;
  });
}

export function webhookUrl(raw: string | undefined): URL | undefined {
  if (!raw) return;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Error("Invalid webhook URL");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Webhook must be an HTTPS URL without credentials");
  return url;
}

export type PremiumAlert = MonitorPair & {
  time: number;
  premium: number;
  previous: number;
  change: number;
  percentChange: number;
  direction: "up" | "down";
  dedupeKey: string;
};
export function detectPremiumAlerts(
  pairs: MonitorPair[],
  history: History,
  now = Infinity,
): PremiumAlert[] {
  return pairs.flatMap((pair) => {
    const calls = new Map(
      (history[pair.callKey] ?? [])
        .filter(([t, , , v]) => t + 60 <= now && v !== 0)
        .map(([time, price]) => [time, price]),
    );
    const matched = (history[pair.putKey] ?? []).flatMap(
      ([time, put, , size]) => {
        if (size === 0) return [];
        const call = calls.get(time);
        return call != null && call > 0 && put > 0
          ? [{ time, premium: call + put }]
          : [];
      },
    );
    if (matched.length < 2) return [];
    const current = matched.at(-1)!,
      previous = matched.at(-2)!;
    if (
      current.time - previous.time !== 60 ||
      (Number.isFinite(now) && now - current.time > 150)
    )
      return [];
    const change = current.premium - previous.premium,
      percentChange = previous.premium ? (change * 100) / previous.premium : 0;
    if (
      Math.abs(change) < pair.points &&
      Math.abs(percentChange) < pair.percent
    )
      return [];
    const direction = change >= 0 ? "up" : "down";
    return [
      {
        ...pair,
        ...current,
        previous: previous.premium,
        change,
        percentChange,
        direction,
        dedupeKey: `${pair.id}:${current.time}:${direction}`,
      },
    ];
  });
}
