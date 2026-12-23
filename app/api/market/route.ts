import { NextRequest, NextResponse } from "next/server";
import {
  candles,
  priorCandles,
  configured,
  openInterest,
  optionExpiries,
  optionHistory,
  optionSnapshot,
  quotes,
  search,
  searchUnderlyings,
  instruments,
  indices,
} from "../../../lib/broker";
import { filters } from "../../../lib/directory";
import { marketFailure } from "../../../lib/xts-response";
import {
  liveVolume,
  pastVolumes,
  recentVolumes,
  volumePage,
} from "../../../lib/index-feed";
import { baskets, batchSize, recentLimit } from "../../../lib/index-volume";
import { database } from "../../../lib/cache";
import {
  startDay,
  nowIST,
  starterSymbols,
  intervals,
  exchanges,
  type ExchangeFilter,
  type Interval,
} from "../../../lib/market";

export const runtime = "nodejs";
const validKey = /^(NSECM|NSEFO|BSECM|BSEFO|MCXFO|NSECO)-\d{1,12}$/;
export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams;
  const action = query.get("action");
  const reply = (value: unknown, status = 200) =>
    NextResponse.json(value, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const local =
    !process.env.VERCEL &&
    process.env.STOCK_VIEW_LOCAL === "1" &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") || "") &&
    ["same-origin", "none", null].includes(req.headers.get("sec-fetch-site"));
  if (action === "status")
    return reply({
      market: configured && Boolean(database || local),
      local: local && !database,
    });
  if (!configured) {
    console.error("Market unavailable", { stage: "broker-config" });
    return reply({ error: "Broker unavailable" }, 503);
  }
  let stage = "user-auth";
  let requestDetails: {
    instrument?: string;
    interval?: string;
    batchSize?: number;
    segments?: string[];
  } = {};
  try {
    if (database) {
      const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
      if (!token || !(await database.auth.getUser(token)).data.user)
        return reply({ error: "Sign in required" }, 401);
    } else if (!local) return reply({ error: "Authentication required" }, 403);
    if (action === "indices") {
      return reply(await indices("NSECM"));
    }
    if (action === "initial") {
      stage = "initial";
      const stocks = await instruments("NSECM");
      return reply(
        starterSymbols
          .map((s) => stocks.find((i) => i.kind === "EQ" && i.symbol === s))
          .filter(Boolean),
      );
    }
    if (action === "futures") {
      stage = "futures";
      const segment = query.get("segment");
      const symbols = new Set(query.get("symbols")?.split(",").filter(Boolean));
      if (
        (segment !== "NSECO" &&
          segment !== "NSEFO" &&
          segment !== "BSEFO" &&
          segment !== "MCXFO") ||
        !symbols.size ||
        symbols.size > 50
      )
        return reply({ error: "Invalid futures request" }, 400);
      const contracts = await instruments(segment);
      return reply(
        contracts.filter(
          (item) => item.kind === "FUT" && symbols.has(item.symbol),
        ),
      );
    }
    if (action === "search") {
      stage = "search";
      const requested = query.get("filter") || "All";
      const filter = requested === "MCX" ? "All" : requested;
      const exchange =
        requested === "MCX" ? "MCX" : query.get("exchange") || "All";
      if (
        !exchanges.some((value) => value === exchange) ||
        !Object.hasOwn(filters, filter)
      )
        return reply({ error: "Invalid filter" }, 400);
      const q = query.get("q")?.trim().slice(0, 64) || "";
      const page = query.get("page");
      if (page !== null && !/^[1-9]\d{0,5}$/.test(page))
        return reply({ error: "Invalid page" }, 400);
      const lookup = query.get("options") === "1" ? searchUnderlyings : search;
      const data = await lookup(
        q,
        filter,
        exchange as ExchangeFilter,
        Number(page ?? 1),
      );
      return reply(page === null ? data.items : data);
    }
    if (action === "chain") {
      stage = "chain";
      const segment = query.get("segment");
      const symbol = query.get("symbol")?.trim();
      if (
        (segment !== "MCXFO" &&
          segment !== "NSECO" &&
          segment !== "NSEFO" &&
          segment !== "BSEFO") ||
        !symbol ||
        symbol.length > 64
      )
        return reply({ error: "Invalid underlying" }, 400);
      const source = query.get("key") || undefined;
      if (
        source &&
        (!validKey.test(source) ||
          (!source.startsWith(segment + "-") &&
            !(segment === "NSEFO" && source.startsWith("NSECM-")) &&
            !(segment === "BSEFO" && source.startsWith("BSECM-"))))
      )
        return reply({ error: "Invalid source" }, 400);
      return reply(await optionExpiries(segment, symbol, source));
    }
    if (action === "index-volume") {
      const symbol = query.get("symbol");
      const mode = query.get("mode");
      const today = startDay(nowIST());
      if (
        (symbol !== "NIFTY" && symbol !== "BANKNIFTY") ||
        query.get("day") !== String(today)
      )
        return reply({ error: "Invalid index or session" }, 400);
      stage = "index-volume";
      requestDetails = { instrument: symbol };
      if (mode === "session") return reply(await liveVolume(symbol, today));
      if (mode === "year") {
        const year = Number(query.get("year"));
        const current = new Date(today * 1000).getUTCFullYear();
        if (Number.isInteger(year) && year <= current && year >= current - 10)
          return reply(await pastVolumes(symbol, today, year));
      }
      const offset = Number(query.get("offset"));
      if (Number.isInteger(offset) && offset >= 0 && offset % batchSize === 0) {
        if (mode === "minutes" && offset < baskets[symbol].size)
          return reply(await volumePage(symbol, today, offset, req.signal));
        if (mode === "recent" && offset < recentLimit)
          return reply(await recentVolumes(symbol, today, offset, req.signal));
      }
      return reply({ error: "Invalid index volume request" }, 400);
    }
    const keys = (query.get("ids") ?? "").split(",");
    if (keys.length > 50 || !keys.every((k) => validKey.test(k)))
      return reply({ error: "Invalid instrument" }, 400);
    requestDetails =
      keys.length === 1
        ? { instrument: keys[0] }
        : {
            batchSize: keys.length,
            segments: [...new Set(keys.map((key) => key.split("-")[0]))],
          };
    if (action === "contracts") {
      stage = "contracts";
      if (!keys.every((key) => /^(NSE|BSE)FO-/.test(key)))
        return reply({ error: "Equity or index derivatives required" }, 400);
      const wanted = new Set(keys);
      const sources = (["NSEFO", "BSEFO"] as const).filter((segment) =>
        keys.some((key) => key.startsWith(segment + "-")),
      );
      return reply(
        (await Promise.all(sources.map(instruments))).flatMap((items) =>
          items.filter((item) => wanted.has(item.key)),
        ),
      );
    }
    if (action === "live-quotes") {
      stage = action;
      if (keys.length > 3)
        return reply({ error: "Expected one pair and reference" }, 400);
      return reply(await quotes(keys, true));
    }
    if (action === "quotes") {
      stage = "quotes";
      return reply(await quotes(keys));
    }
    if (action === "oi-history") {
      if (keys.length > 4) return reply({ error: "Too many contracts" }, 400);
      stage = "oi-history";
      const date = query.get("date");
      const today = startDay(nowIST());
      const start = date === null ? today : Date.parse(date) / 1000;
      if (
        !Number.isFinite(start) ||
        start > today ||
        start < today - 365 * 86400 ||
        (date !== null &&
          new Date(start * 1000).toISOString().slice(0, 10) !== date)
      )
        return reply({ error: "Invalid session" }, 400);
      return reply(await optionHistory(keys, req.signal, start));
    }
    if (action === "oi" || action === "oi-snapshot") {
      if (keys.some((key) => key.includes("CM-")))
        return reply({ error: "Open interest requires derivatives" }, 400);
      stage = action;
      return reply(
        action === "oi" ? await openInterest(keys) : await optionSnapshot(keys),
      );
    }
    const interval = query.get("interval") || "";
    if (
      (action === "candles" || action === "prior") &&
      Object.hasOwn(intervals, interval)
    ) {
      stage = action;
      const load = action === "prior" ? priorCandles : candles;
      requestDetails = { instrument: keys[0], interval };
      return reply(await load(keys[0], interval as Interval));
    }
    return reply({ error: "Unknown request" }, 400);
  } catch (error) {
    const failure = marketFailure(error);
    if ("upstreamStatus" in failure && failure.upstreamStatus === 429)
      return reply({ error: "Market requests temporarily limited" }, 429);
    console.error("Market unavailable", {
      stage,
      ...requestDetails,
      ...failure,
    });
    return reply({ error: "Eureka is unavailable. Try again shortly." }, 503);
  }
}
