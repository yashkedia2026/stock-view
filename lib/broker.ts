import { parseDerivative } from "./contracts";
import { parseOpenInterest, type InterestMap } from "./open-interest";
import {
  optionDirectory,
  parseMinutes,
  type History,
  type Snapshot,
} from "./option-chain";
import { cached, invalidateToken } from "./cache";
import { XtsError, xtsCredential, xtsResult } from "./xts-response";
import {
  aggregate,
  day,
  intervals,
  nowIST,
  periodStart,
  startDay,
  type Instrument,
  type Interval,
  type Quote,
  type Segment,
  type Bar,
} from "./market";

const codes = { NSECM: 1, NSEFO: 2, MCXFO: 51 };
const base = "https://algo.eurekasecurities.net/apimarketdata";
const appKey = xtsCredential(process.env.XTS_APP_KEY);
const secretKey = xtsCredential(process.env.XTS_SECRET_KEY);
export const configured = Boolean(appKey && secretKey);
type Params = Record<string, string | number>;
async function call(path: string, params: object, token?: string) {
  const get = path === "instruments/ohlc";
  const query = get
    ? "?" + new URLSearchParams(params as Record<string, string>)
    : "";
  const response = await fetch(base + "/" + path + query, {
    method: get ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { authorization: token } : {}),
    },
    body: get ? undefined : JSON.stringify(params),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  }).catch((error) => {
    throw new XtsError(
      path,
      0,
      error?.name === "TimeoutError" ? "timeout" : "network",
    );
  });
  return xtsResult(response, path);
}
// Only pause new login attempts from this worker. A valid shared session
// created elsewhere must remain usable immediately.
let retryLoginAt = 0;
async function session(): Promise<string> {
  return cached(
    "xts-session",
    23 * 3600,
    async () => {
      if (Date.now() < retryLoginAt) {
        throw new XtsError("auth/login", 0, "login-cooldown");
      }
      const result = await call("auth/login", {
        appKey,
        secretKey,
        source: "WEBAPI",
      }).catch((error) => {
        if (
          error instanceof XtsError &&
          error.status >= 400 &&
          error.status < 500
        )
          retryLoginAt = Date.now() + 30_000;
        throw error;
      });
      if (!result?.token) throw Error("Eureka login failed");
      return String(result.token);
    },
    true,
  );
}
async function broker(path: string, params: object, minIntervalMs = 0) {
  for (let i = 0; i < 2; i++) {
    const token = await session();
    // The next Excel page is requested only after this one returns. Count
    // time spent waiting for XTS toward the interval, including on auth retries.
    const start = performance.now();
    const result = await call(path, params, token);
    if (minIntervalMs) {
      const remaining = Math.ceil(minIntervalMs - (performance.now() - start));
      if (remaining > 0)
        await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    if (result !== null) return result;
    await invalidateToken(token);
  }
  throw Error("Session expired");
}

export function instruments(segment: Segment): Promise<Instrument[]> {
  return cached(
    "instruments-v2-" + segment + "-" + startDay(nowIST()),
    day,
    async () => {
      const master: string = await broker("instruments/master", {
        exchangeSegmentList: [segment],
      });
      const list: Instrument[] =
        segment === "NSECM"
          ? [
              {
                key: "NSECM-26000",
                symbol: "NIFTY",
                name: "Nifty 50",
                kind: "INDEX",
                segment,
              },
              {
                key: "NSECM-26001",
                symbol: "BANKNIFTY",
                name: "Nifty Bank",
                kind: "INDEX",
                segment,
              },
            ]
          : [];
      const today = new Date(nowIST() * 1000).toISOString().slice(0, 10);
      for (const line of master.split("\n")) {
        const fields = line.split("|");
        const [market, id, , symbol] = fields;
        const series = fields[5] ?? "";
        if (market !== segment || !/^\d+$/.test(id) || !symbol) continue;
        const key = segment + "-" + id;
        if (segment === "NSECM") {
          if (series === "EQ") {
            const name = (fields[18] || fields[14] || symbol)
              .trim()
              .replace(/-EQ$/, "")
              .split(" ")
              .map((word) =>
                word === symbol || word.length <= 2
                  ? word
                  : word[0] + word.slice(1).toLowerCase(),
              )
              .join(" ");
            const isin = fields[15]?.trim();
            list.push({ key, symbol, segment, kind: "EQ", name, isin });
          }
          continue;
        }
        const contract = parseDerivative(fields, segment, today);
        if (contract) list.push(contract);
      }
      return list;
    },
  );
}
export async function search(query: string, filter: string) {
  const segments: Segment[] =
    filter === "EQ" || filter === "INDEX"
      ? ["NSECM"]
      : filter === "MCX"
        ? ["MCXFO"]
        : filter === "All"
          ? ["NSECM", "NSEFO", "MCXFO"]
          : ["NSEFO", "MCXFO"];
  const words = query.toUpperCase().split(/\s+/);
  const sources = await Promise.allSettled(segments.map(instruments));
  if (sources.every((s) => s.status === "rejected"))
    throw Error("Search unavailable");
  const matches = sources
    .flatMap((s) => (s.status === "fulfilled" ? s.value : []))
    .filter((i) => {
      if (["EQ", "INDEX", "FUT"].includes(filter) && i.kind !== filter)
        return false;
      if (filter === "OPT" && i.kind !== "CE" && i.kind !== "PE") return false;
      const haystack = [i.symbol, i.name, i.expiry, i.kind, i.strike]
        .join(" ")
        .toUpperCase();
      return words.every((word) => haystack.includes(word));
    });
  const rank = (i: Instrument) =>
    (i.symbol === words[0] ? 0 : i.symbol.startsWith(words[0]) ? 4 : 8) +
    (i.kind === "EQ" || i.kind === "INDEX" ? 0 : i.kind === "FUT" ? 1 : 2);
  return matches
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.expiry ?? "").localeCompare(b.expiry ?? "") ||
        a.symbol.localeCompare(b.symbol),
    )
    .slice(0, 80);
}
function tradingKey(key: string) {
  const [segment, id] = key.split("-");
  return {
    exchangeSegment: codes[segment as Segment],
    exchangeInstrumentID: Number(id),
  };
}
async function quoteBatch(batch: string[], minIntervalMs = 0) {
  const out: Record<string, Quote> = {};
  const result = await broker(
    "instruments/quotes",
    {
      instruments: batch.map(tradingKey),
      xtsMessageCode: 1501,
      publishFormat: "JSON",
    },
    minIntervalMs,
  );
  for (const row of result.listQuotes) {
    const raw = typeof row === "string" ? JSON.parse(row) : row;
    const q = raw.Touchline || raw;
    const key = batch.find((k) => {
      const item = tradingKey(k);
      return (
        item.exchangeInstrumentID === Number(raw.ExchangeInstrumentID) &&
        item.exchangeSegment === Number(raw.ExchangeSegment)
      );
    });
    if (!key || !(Number(q.LastTradedPrice) > 0)) continue;
    const timestamp = Number(q.LastUpdateTime);
    const updated = timestamp < 1600000000 ? timestamp + 315532800 : timestamp;
    out[key] = {
      price: +q.LastTradedPrice,
      change: +q.PercentChange,
      previous: +q.Close,
      open: +q.Open,
      high: +q.High,
      low: +q.Low,
      volume: +q.TotalTradedQuantity,
      updated: Number.isFinite(timestamp) && timestamp > 0 ? updated : 0,
    };
  }
  return out;
}

// The Excel route caches each page as a unit. Fetch it in one XTS call.
export async function excelQuotes(keys: string[]) {
  if (!keys.length || keys.length > 50) throw Error("Invalid Excel batch");
  const out = await quoteBatch(keys, 1100);
  if (!Object.keys(out).length) throw Error("No prices");
  return out;
}

async function batchCacheKey(prefix: string, ids: string[]) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(ids.join(",")),
  );
  return prefix + "-" + Buffer.from(digest).toString("hex");
}

export async function optionExpiries(
  segment: "NSEFO" | "MCXFO",
  symbol: string,
) {
  const [contracts, cash] = await Promise.all([
    instruments(segment),
    segment === "NSEFO" ? instruments("NSECM") : [],
  ]);
  return optionDirectory(
    contracts,
    symbol,
    cash.find((item) => item.symbol === symbol)?.key,
  );
}

export async function openInterest(keys: string[]) {
  const ids = [...new Set(keys)].sort();
  return cached(
    await batchCacheKey("oi", ids),
    20,
    async () => {
      const out: InterestMap = {};
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50);
        const result = await broker("instruments/quotes", {
          instruments: batch.map(tradingKey),
          xtsMessageCode: 1510,
          publishFormat: "JSON",
        });
        Object.assign(out, parseOpenInterest(result.listQuotes, batch));
      }
      return out;
    },
    true,
  );
}

export async function optionSnapshot(keys: string[]): Promise<Snapshot> {
  const ids = [...new Set(keys)].sort();
  const interest = await openInterest(ids);
  const prices = await cached(
    await batchCacheKey("option-prices", ids),
    20,
    () => quoteBatch(ids),
    true,
  ).catch(() => ({}));
  return { interest, quotes: prices };
}

// Read a few minute series at a time, sharing results across viewers.
export async function optionHistory(keys: string[], signal: AbortSignal) {
  const start = startDay(nowIST());
  const out: History = {};
  for (const key of new Set(keys)) {
    signal.throwIfAborted();
    out[key] = await cached(
      "oi-minutes-" + key,
      Math.min(90, start + day - nowIST()),
      async () => {
        const result = await broker(
          "instruments/ohlc",
          {
            ...tradingKey(key),
            compressionValue: 60,
            startTime: stamp(start),
            endTime: stamp(start + day - 1),
          },
          1000,
        ).catch((error) => {
          // A contract without intraday bars must not block the rest of the chain.
          if (
            error instanceof XtsError &&
            error.endpoint === "instruments/ohlc" &&
            error.message === "rejected" &&
            [200, 400, 404].includes(error.status)
          )
            return {};
          throw error;
        });
        return parseMinutes(
          result.dataReponse || result.dataResponse || "",
          start,
          start + day - 1,
        );
      },
      true,
    );
  }
  return out;
}

export async function quotes(keys: string[]) {
  const ids = [...new Set(keys)].sort();
  return cached(
    await batchCacheKey("quotes", ids),
    5,
    async () => {
      const out: Record<string, Quote> = {};
      for (let offset = 0; offset < ids.length; offset += 10) {
        const batch = ids.slice(offset, offset + 10);
        Object.assign(out, await quoteBatch(batch));
      }
      if (!Object.keys(out).length) throw Error("No prices");
      return out;
    },
    true,
  );
}
function stamp(t: number) {
  const d = new Date(t * 1000);
  return (
    d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }) +
    " " +
    d.toISOString().slice(8, 10) +
    " " +
    d.getUTCFullYear() +
    " " +
    d.toISOString().slice(11, 19).replaceAll(":", "")
  );
}
async function history(
  key: string,
  step: number | string,
  start: number,
  finish: number,
) {
  const params: Params = {
    ...tradingKey(key),
    compressionValue: step,
    startTime: stamp(start),
    endTime: stamp(finish),
  };
  const result = await broker("instruments/ohlc", params);
  const raw: string = result.dataReponse || result.dataResponse || "";
  const bars = new Map<number, Bar>();
  for (const row of raw.split(",")) {
    const [ts, open, high, low, close, volume] = row.split("|").map(Number);
    if (!ts || !(low > 0) || !Number.isFinite(close) || !(high >= low))
      continue;
    let time = ts;
    if (typeof step === "number") {
      const origin = startDay(ts) + (key.startsWith("MCX") ? 32400 : 33300);
      time = origin + Math.floor((ts - origin) / step) * step;
    }
    bars.set(time, { time, open, high, low, close, volume: volume || 0 });
  }
  return [...bars.values()].sort((a, b) => a.time - b.time);
}
export async function candles(key: string, interval: Interval) {
  const step = intervals[interval];
  const today = startDay(nowIST());
  const intraday = typeof step === "number";
  if (intraday) {
    return cached(key + interval + today, 8, () =>
      history(key, step, today, today + day - 1),
    );
  }
  const daily = await cached(key + "daily" + today, 900, () =>
    history(key, "D", today - 3652 * day, today + day - 1),
  );
  const last = daily.at(-1);
  let combined = daily;
  if (!last || startDay(last.time) < today) {
    const current = await cached(key + "current" + today, 9, () =>
      history(key, 60, today, today + day - 1),
    ).catch(() => []);
    combined = daily.concat(current.filter((b) => startDay(b.time) === today));
  }
  return aggregate(combined, (t) => periodStart(t, interval));
}
