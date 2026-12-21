import type { Instrument, Quote, ExchangeFilter } from "./market";
import groups from "./sectors.json" with { type: "json" };

// NSE Nifty Total Market, Industry grouped by Symbol, retrieved 2026-12-18.
// https://archives.nseindia.com/content/indices/ind_niftytotalmarket_list.csv
const sectors = new Map<string, string>();
for (const [sector, symbols] of Object.entries(groups)) {
  for (const symbol of symbols) sectors.set(symbol, sector);
}
const indexSymbols = new Set([
  "NIFTY",
  "BANKNIFTY",
  "NIFTYNXT50",
  "MIDCPNIFTY",
  "FINNIFTY",
]);

export function sectorFor(item: Instrument) {
  if (
    item.kind === "INDEX" ||
    item.indexDerivative ||
    item.segment === "MCXFO" ||
    item.segment === "NSECO" ||
    ["REIT", "InvIT", "SGB"].includes(item.kind) ||
    (item.segment === "NSEFO" && indexSymbols.has(item.symbol))
  )
    return "No sector";
  return sectors.get(item.symbol) ?? "Unclassified";
}

export const types = [
  "All",
  "Equities",
  "Futures",
  "Options",
  "Indices",
  "SME",
  "REITs",
  "InvITs",
  "Gold bonds",
  "Commodities",
] as const;
export const movements = ["All", "Gainers", "Losers", "Unchanged"] as const;
export const columns = {
  symbol: "Symbol",
  price: "Last price",
  change: "Chg %",
};
export type Column = keyof typeof columns;
type Sort = { column: Column; direction: "asc" | "desc" } | null;
export type WatchView = {
  query: string;
  exchange: ExchangeFilter;
  type: (typeof types)[number] | "MCX";
  movement: (typeof movements)[number];
  sector: string;
  sort: Sort;
};
export const initialView: WatchView = {
  query: "",
  exchange: "All",
  type: "All",
  movement: "All",
  sector: "",
  sort: null,
};

export function nextSort(current: Sort, column: Column): Sort {
  const first = column === "symbol" ? "asc" : "desc";
  if (current?.column !== column) return { column, direction: first };
  if (current.direction !== first) return null;
  return { column, direction: first === "asc" ? "desc" : "asc" };
}

type Row = { item: Instrument; quote?: Quote; sector: string; label: string };
const categories = {
  EQ: "Equities",
  BE: "Equities",
  BZ: "Equities",
  IT: "Equities",
  PP: "Equities",
  SME: "SME",
  REIT: "REITs",
  InvIT: "InvITs",
  SGB: "Gold bonds",
  INDEX: "Indices",
  FUT: "Futures",
  CE: "Options",
  PE: "Options",
};

export function visibleRows(
  rows: Row[],
  { query, type, exchange, movement, sector, sort }: WatchView,
) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = rows.filter((row) => {
    const { item, quote } = row;
    if (exchange !== "All" && !item.segment.startsWith(exchange)) return false;
    if (
      type === "MCX"
        ? item.segment !== "MCXFO"
        : type === "Commodities"
          ? item.segment !== "MCXFO" && item.segment !== "NSECO"
          : type !== "All" &&
            categories[item.kind] !== type &&
            !(type === "Equities" && item.kind === "SME")
    )
      return false;
    if (sector && sector !== row.sector) return false;
    if (movement !== "All") {
      if (!quote || !Number.isFinite(quote.change)) return false;
      const direction =
        quote.change > 0
          ? "Gainers"
          : quote.change < 0
            ? "Losers"
            : "Unchanged";
      if (direction !== movement) return false;
    }
    if (!terms.length) return true;
    const text = [
      item.symbol,
      item.name,
      row.label,
      item.expiry,
      item.strike,
      item.kind,
      item.series,
      item.isin,
      item.segment,
      item.segment === "BSECM" ? item.key?.slice(6) : "",
      row.sector,
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  if (!sort) return visible;
  const { column, direction } = sort;
  const sign = direction === "asc" ? 1 : -1;
  return visible.sort((a, b) => {
    if (column === "symbol")
      return (
        sign *
        a.item.symbol.localeCompare(b.item.symbol, "en", { numeric: true })
      );
    const left = a.quote?.[column],
      right = b.quote?.[column];
    // Missing values always go last. A real 0% change is still a quote.
    if (left == null || !Number.isFinite(left))
      return right == null || !Number.isFinite(right) ? 0 : 1;
    if (right == null || !Number.isFinite(right)) return -1;
    return sign * (left - right);
  });
}
