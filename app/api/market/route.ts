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
import { marketFailure } from "../../../lib/xts-response";
import { database } from "../../../lib/cache";
import { starterSymbols, intervals, type Interval } from "../../../lib/market";

export const runtime = "nodejs";
const validKey = /^(NSECM|NSEFO|MCXFO)-\d{1,12}$/;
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
          .map((s) => stocks.find((i) => i.symbol === s))
          .filter(Boolean),
      );
    }
    if (action === "futures") {
      stage = "futures";
      const segment = query.get("segment");
      const symbols = new Set(query.get("symbols")?.split(",").filter(Boolean));
      if (
        (segment !== "NSEFO" && segment !== "MCXFO") ||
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
      const filter = query.get("filter") || "All";
      const defaultQuery =
        filter === "INDEX" ? "NIFTY" : filter === "MCX" ? "GOLD" : "RELIANCE";
      const q = query.get("q")?.trim().slice(0, 64) || defaultQuery;
      return reply(await search(q, filter));
    }
    if (action === "chain") {
      stage = "chain";
      const segment = query.get("segment");
      const symbol = query.get("symbol")?.trim();
      if (
        (segment !== "MCXFO" && segment !== "NSEFO") ||
        !symbol ||
        symbol.length > 64
      )
        return reply({ error: "Invalid underlying" }, 400);
      return reply(await optionExpiries(segment, symbol));
    }
    const keys = (query.get("ids") ?? "").split(",");
    if (keys.length > 50 || !keys.every((k) => validKey.test(k)))
      return reply({ error: "Invalid instrument" }, 400);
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
      if (keys.some((key) => key.startsWith("NSECM-")))
        return reply({ error: "Open interest requires derivatives" }, 400);
      stage = action;
      return reply(
        action === "oi" ? await openInterest(keys) : await optionSnapshot(keys),
      );
    }
    const interval = query.get("interval") || "";
    if (action === "candles" && Object.hasOwn(intervals, interval)) {
      stage = "candles";
      return reply(await candles(keys[0], interval as Interval));
    }
    return reply({ error: "Unknown request" }, 400);
  } catch (error) {
    console.error("Market unavailable", { stage, ...marketFailure(error) });
    return reply({ error: "Eureka is unavailable. Try again shortly." }, 503);
  }
}
