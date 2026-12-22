import { NextRequest, NextResponse } from "next/server";
import {
  candles,
  configured,
  openInterest,
  optionExpiries,
  optionHistory,
  optionSnapshot,
  quotes,
  search,
  instruments,
} from "../../../lib/broker";
import { filters } from "../../../lib/directory";
import { marketFailure } from "../../../lib/xts-response";
import { database } from "../../../lib/cache";
import {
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
      const data = await search(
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
    if (action === "quotes") {
      stage = "quotes";
      return reply(await quotes(keys));
    }
    if (action === "oi-history") {
      if (keys.length > 4) return reply({ error: "Too many contracts" }, 400);
      stage = "oi-history";
      return reply(await optionHistory(keys, req.signal));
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
    if (action === "candles" && Object.hasOwn(intervals, interval)) {
      stage = "candles";
      requestDetails = { instrument: keys[0], interval };
      return reply(await candles(keys[0], interval as Interval));
    }
    return reply({ error: "Unknown request" }, 400);
  } catch (error) {
    console.error("Market unavailable", {
      stage,
      ...requestDetails,
      ...marketFailure(error),
    });
    return reply({ error: "Eureka is unavailable. Try again shortly." }, 503);
  }
}
