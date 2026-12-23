import { cached } from "./cache";
import {
  instruments,
  memberMinutes,
  memberQuotes,
  indices,
  candles,
} from "./broker";
import { startDay, nowIST, day } from "./market";
import {
  archiveVolumes,
  recentLimit,
  baskets,
  batchSize,
  closingVolumes,
  memberKeys,
  readMembers,
  sessionClose,
  sessionTotal,
  sumMatching,
  type Basket,
  type MinutePage,
  type VolumePoint,
} from "./index-volume";

const archive = "https://nsearchives.nseindia.com/content/indices/";

async function download(url: string) {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  });
  if (!response.ok) throw Error("NSE feed unavailable");
  return response.text();
}

function members(symbol: Basket, today: number) {
  const id = "members-" + symbol + "-" + today;
  return cached(id, day, async () => {
    const roster = await cached(
      id + "-list",
      day,
      async () => {
        const file = baskets[symbol].file;
        try {
          return readMembers(await download(archive + file), symbol);
        } catch {
          return readMembers(
            await download(
              "https://www.niftyindices.com/IndexConstituent/" + file,
            ),
            symbol,
          );
        }
      },
      true,
    );
    return memberKeys(roster, await instruments("NSECM"));
  });
}

export async function liveVolume(symbol: Basket, today: number) {
  return cached(
    "shares-" + symbol + "-" + today,
    25,
    async () => {
      try {
        const keys = await members(symbol, today);
        const quotes = await memberQuotes(keys);
        return sessionTotal(keys, quotes, today, nowIST());
      } catch (error) {
        if (nowIST() < today + sessionClose) throw error;
        const shares = (await closingFile(today))[symbol];
        if (shares == null) throw error;
        return { shares, asOf: today + sessionClose };
      }
    },
    true,
  );
}

// One sequential, bounded page per request. All intraday intervals share
// the same minute cache. Only minutes already closed before fetch are usable.
export async function volumePage(
  symbol: Basket,
  today: number,
  offset: number,
  signal: AbortSignal,
): Promise<MinutePage> {
  const keys = await members(symbol, today);
  const roster = keys.join(".");
  const id = ["shares-min", symbol, today, offset, roster].join("-");
  return cached(
    id,
    nowIST() > today + sessionClose + 120 ? 3600 : 75,
    async () => {
      const through = Math.min(
        today + sessionClose,
        Math.floor(nowIST() / 60) * 60,
      );
      const series: VolumePoint[][] = [];
      for (const key of keys.slice(offset, offset + batchSize)) {
        signal.throwIfAborted();
        const data = await memberMinutes(key, today);
        series.push(data.filter(([t]) => t < through));
      }
      return {
        points: sumMatching(series),
        through,
        done: offset + series.length,
        total: keys.length,
        roster,
      };
    },
    true,
  );
}

function nseDate(t: number) {
  return new Date(t * 1000)
    .toISOString()
    .slice(0, 10)
    .split("-")
    .reverse()
    .join("-");
}

async function sessions(symbol: Basket, today: number) {
  return cached(
    "shares-calendar-" + symbol + "-" + today,
    900,
    async () => {
      const index = (await indices("NSECM")).find(
        (item) => item.symbol === symbol,
      );
      if (!index) throw Error("Index calendar unavailable");
      const days = await candles(index.key, "1D");
      if (!days.length) throw Error("Empty index calendar");
      return days
        .map((b) => b.time)
        .filter((t) => t < today)
        .reverse();
    },
    true,
  );
}

export async function pastVolumes(symbol: Basket, today: number, year: number) {
  const from = Date.UTC(year, 0, 1) / 1000;
  const to = Math.min(Date.UTC(year + 1, 0, 1) / 1000, today) - day;
  const calendar = (await sessions(symbol, today)).filter(
    (t) => t >= from && t <= to,
  );
  if (!calendar.length) return { calendar, points: [] };
  const points = await cached(
    "shares-history-" + symbol + "-" + to,
    day,
    async () => {
      const params = new URLSearchParams({
        indexType: baskets[symbol].name,
        from: nseDate(from),
        to: nseDate(to),
      });
      const payload = JSON.parse(
        await download(
          "https://www.nseindia.com/api/historical/indicesHistory?" + params,
        ),
      );
      const values = archiveVolumes(
        payload?.data?.indexTurnoverRecords,
        symbol,
        from,
        to,
      );
      if (!values.length) throw Error("No index shares");
      return values;
    },
    true,
  ).catch(() => []);
  return { calendar, points };
}

function closingFile(t: number) {
  return cached(
    "nse-index-close-" + t,
    365 * day,
    async () => {
      const url =
        archive + "ind_close_all_" + nseDate(t).replaceAll("-", "") + ".csv";
      return closingVolumes(await download(url), t);
    },
    true,
  );
}

// Fallback for a blocked/missing bulk feed. Bound the backfill to recent
// sessions and cache each official closing file once across both indices.

export async function recentVolumes(
  symbol: Basket,
  today: number,
  offset: number,
  signal: AbortSignal,
) {
  const dates = (await sessions(symbol, today)).slice(
    offset,
    Math.min(offset + batchSize, recentLimit),
  );
  const points: VolumePoint[] = [];
  for (const t of dates) {
    signal.throwIfAborted();
    const totals = await closingFile(t).catch(() => undefined);
    const value = totals?.[symbol];
    if (value != null) points.push([t, value]);
  }
  if (dates.length && !points.length)
    throw Error("Index closing data unavailable");
  return points;
}
