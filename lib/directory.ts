import type {
  CashSegment,
  Instrument,
  Kind,
  SearchPage,
  Segment,
  ExchangeFilter,
} from "./market";

// XTS index names and their corresponding derivative symbols differ.
// Keep the instrument ID from the exchange directory, including for saved NIFTY keys.
const aliases = new Map([
  ["NSECM:NIFTY 50", "NIFTY"],
  ["NSECM:NIFTY BANK", "BANKNIFTY"],
  ["NSECM:NIFTY FIN SERVICE", "FINNIFTY"],
  ["NSECM:NIFTY MID SELECT", "MIDCPNIFTY"],
  ["NSECM:NIFTY NEXT 50", "NIFTYNXT50"],
  ["BSECM:SNSX50", "SENSEX50"],
]);

export function parseIndices(
  segment: CashSegment,
  entries: unknown,
): Instrument[] {
  const indices = new Map<string, Instrument>();
  if (!Array.isArray(entries)) return [];
  for (const entry of entries) {
    if (typeof entry !== "string") continue;
    const match = /^(.+)_(\d{1,12})$/.exec(entry.trim());
    if (!match) continue;
    const name = match[1].trim().replace(/\s+/g, " ").toUpperCase();
    if (!name) continue;
    const key = segment + "-" + match[2];
    const symbol = aliases.get(segment + ":" + name) ?? name;
    indices.set(key, { key, name, symbol, kind: "INDEX", segment });
  }
  return [...indices.values()];
}

// XTS marks bonds, government securities and even SPOT index rows as type 8 on BSE.
const bseGroups = new Set([
  "A",
  "B",
  "X",
  "XT",
  "T",
  "M",
  "MT",
  "MS",
  "NS",
  "NT",
  "TS",
  "Z",
  "ZP",
  "P",
  "Y",
  "E",
  "IF",
]);
// Preserve series so similarly named securities remain distinguishable. EQ also
// defines the existing Excel universe, so other NSE groups retain their own kind.
const cashKinds = new Map<string, Kind>([
  ["EQ", "EQ"],
  ["BE", "BE"],
  ["BZ", "BZ"],
  ["IT", "IT"],
  ["SM", "SME"],
  ["ST", "SME"],
  ["SZ", "SME"],
  ["RR", "REIT"],
  ["RT", "REIT"],
  ["IV", "InvIT"],
  ["ID", "InvIT"],
  ["GB", "SGB"],
]);
const mcxNames = new Map([
  ["MCXENRGDEX", "Energy"],
  ["MCXCOPRDEX", "Copper"],
  ["MCXSILVDEX", "Silver"],
  ["MCXALUMDEX", "Aluminium"],
  ["MCXMETLDEX", "Metals"],
  ["MCXBULLDEX", "Bullion"],
  ["MCXLEADEX", "Lead"],
  ["MCXCRUDEX", "Crude oil"],
  ["MCXZINCDEX", "Zinc"],
  ["MCXGOLDEX", "Gold"],
  ["MCXCOMPDEX", "Composite"],
  ["MCXNGASDEX", "Natural gas"],
]);
export function parseCommodityIndex(fields: string[]): Instrument | undefined {
  const [segment, id, type, symbol, , series] = fields;
  if (
    segment !== "MCXFO" ||
    type !== "16" ||
    series !== "INDEX" ||
    !symbol ||
    !/^\d{1,12}$/.test(id)
  )
    return;
  return {
    key: segment + "-" + id,
    segment,
    kind: "INDEX",
    symbol,
    contractId: fields[7],
    name: "MCX " + (mcxNames.get(symbol) ?? symbol) + " index",
  };
}

export function parseCash(
  fields: string[],
  segment: CashSegment,
): Instrument | undefined {
  const [market, id, type, symbol, , series, , contractId] = fields;
  if (market !== segment || !/^\d{1,12}$/.test(id) || !symbol) return;
  if (type !== "8" || !series) return;
  const kind =
    segment === "NSECM"
      ? (cashKinds.get(series) ??
        (/^[EX][1-9A-Z]$/.test(series) ? "PP" : undefined))
      : bseGroups.has(series)
        ? "EQ"
        : undefined;
  if (!kind) return;
  const name = (fields[18] || fields[14] || symbol)
    .trim()
    .replace(/-[A-Z0-9]+$/, (suffix) => (suffix === "-" + series ? "" : suffix))
    .split(" ")
    .map((word) =>
      word === symbol || word.length <= 2
        ? word
        : word[0] + word.slice(1).toLowerCase(),
    )
    .join(" ");
  return {
    key: segment + "-" + id,
    symbol,
    segment,
    kind,
    ...(segment === "NSECM" ? { series } : {}),
    name,
    isin: fields[15]?.trim(),
    contractId,
  };
}

export function searchSegments(filter: string, exchange: ExchangeFilter) {
  const all: Segment[] = ["NSECM", "BSECM", "NSEFO", "BSEFO", "NSECO", "MCXFO"];
  return all.filter((segment) => {
    if (exchange !== "All" && !segment.startsWith(exchange)) return false;
    if (filter === "INDEX")
      return segment.endsWith("CM") || segment === "MCXFO";
    if (filter === "CO") return segment === "NSECO" || segment === "MCXFO";
    if (filter === "EQ") return segment.endsWith("CM");
    if (["SME", "REIT", "InvIT", "SGB"].includes(filter))
      return segment === "NSECM";
    if (filter === "FUT" || filter === "OPT") return !segment.endsWith("CM");
    return true;
  });
}

export const filters = {
  All: "All",
  EQ: "Equities",
  INDEX: "Indices",
  FUT: "Futures",
  OPT: "Options",
  SME: "SME",
  REIT: "REITs",
  InvIT: "InvITs",
  SGB: "Gold bonds",
  CO: "Commodities",
} as const;
const equityKinds = new Set(["EQ", "SME", "BE", "BZ", "IT", "PP"]);
function matchesType(item: Instrument, filter: string) {
  if (filter === "All") return true;
  if (filter === "EQ") return equityKinds.has(item.kind);
  if (filter === "OPT") return item.kind === "CE" || item.kind === "PE";
  if (filter === "CO")
    return item.segment === "MCXFO" || item.segment === "NSECO";
  return item.kind === filter;
}
const popular = [
  "NIFTY",
  "BANKNIFTY",
  "SENSEX",
  "BANKEX",
  "INDIA VIX",
  "FINNIFTY",
  "RELIANCE",
  "TCS",
  "HDFCBANK",
  "INFY",
  "GOLD",
  "CRUDEOIL",
];
const normalize = (name: string) =>
  name.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function findInstruments(
  items: Instrument[],
  query: string,
  filter: string,
) {
  const words = query.toUpperCase().trim().split(/\s+/).filter(Boolean);
  const phrase = words.join(" ");
  const joined = normalize(phrase);
  const matches: { item: Instrument; rank: number }[] = [];
  for (const item of items) {
    const { symbol, kind, segment, name } = item;
    if (!matchesType(item, filter)) continue;
    const index = kind === "INDEX";
    const i = popular.indexOf(symbol);
    const code = segment === "BSECM" ? item.key.slice(6) : "";
    const compact = index ? normalize(name) : "";
    if (words.length) {
      const text = [
        symbol,
        name,
        code,
        item.expiry,
        kind,
        item.strike,
        segment.slice(0, 3),
        segment,
        item.series,
        item.isin,
        kind === "SGB" ? "sovereign gold bond" : "",
        segment === "NSECO" || segment === "MCXFO"
          ? "commodity commodities"
          : "",
      ]
        .join(" ")
        .toUpperCase();
      const extra = index
        ? compact +
          " " +
          compact
            .replace("SMLCAP", "SMALLCAP")
            .replace("PVT", "PRIVATE")
            .replace("FINSERVICE", "FINANCIALSERVICES")
            .replace("MIDSELECT", "MIDCAPSELECT")
        : "";
      if (
        !words.every(
          (word) => text.includes(word) || (index && extra.includes(word)),
        )
      )
        continue;
    }
    const exact =
      symbol === phrase ||
      (index && joined && compact === joined) ||
      (code && code === phrase);
    const priority = !words.length
      ? i < 0
        ? popular.length
        : i
      : exact
        ? 0
        : symbol.startsWith(words[0])
          ? 1
          : 2;
    const typeRank =
      kind === "FUT" ? 1 : kind === "CE" || kind === "PE" ? 2 : 0;
    const rank = words.length
      ? priority * 4 + typeRank
      : typeRank * 100 + priority;
    matches.push({ item, rank });
  }
  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.item.expiry ?? "").localeCompare(b.item.expiry ?? "") ||
      a.item.symbol.localeCompare(b.item.symbol) ||
      (a.item.strike ?? 0) - (b.item.strike ?? 0) ||
      a.item.kind.localeCompare(b.item.kind) ||
      a.item.key.localeCompare(b.item.key),
  );
  return matches.map((match) => match.item);
}
export function searchPage(
  matches: Instrument[],
  requested: number,
  partial = false,
): SearchPage {
  const size = 80;
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const page = Math.min(pages, Math.max(1, requested));
  return {
    items: matches.slice((page - 1) * size, page * size),
    page,
    pages,
    total: matches.length,
    partial,
  };
}

// Derive selectable underlyings from actual paired contracts. Keep the
// exchange in every lookup since the same ticker may trade on two venues.
export function optionUnderlyings(
  contracts: Instrument[],
  references: Instrument[],
) {
  const bySymbol = new Map(references.map((r) => [r.kind + ":" + r.symbol, r]));
  const byId = new Map(
    references
      .filter((r) => r.contractId && r.contractId !== "-1")
      .map((r) => [r.contractId, r]),
  );
  const futures = contracts.filter(
    (c) => c.kind === "FUT" && c.instrumentType === 1,
  );
  const paired = new Map<string, string>();
  const selected = new Map<string, Instrument>();
  for (const c of contracts) {
    if (
      (c.kind !== "CE" && c.kind !== "PE") ||
      !c.expiry ||
      !c.strike ||
      c.strike <= 0
    )
      continue;
    const key = [c.segment, c.symbol, c.underlyingId, c.expiry, c.strike].join(
      ":",
    );
    const side = paired.get(key);
    if (!side) {
      paired.set(key, c.kind);
      continue;
    }
    if (side === c.kind) continue;
    let ref: Instrument | undefined;
    if (c.segment === "MCXFO" || c.segment === "NSECO") {
      if (!c.underlyingId || c.underlyingId === "-1") continue;
      if (c.segment === "MCXFO" && !c.indexDerivative) {
        ref = byId.get(c.underlyingId);
        if (
          ref?.kind !== "FUT" ||
          ref.instrumentType !== 1 ||
          ref.symbol !== c.symbol
        )
          continue;
      } else if (c.segment === "MCXFO" && c.indexDerivative) {
        ref = references.find(
          (i) =>
            i.kind === "INDEX" &&
            i.contractId === c.underlyingId &&
            i.symbol === c.symbol,
        );
      } else {
        ref = futures
          .filter(
            (i) =>
              i.symbol === c.symbol &&
              i.underlyingId === c.underlyingId &&
              i.expiry! >= c.expiry!,
          )
          .sort((a, b) => a.expiry!.localeCompare(b.expiry!))[0];
      }
    } else if (
      c.segment === "BSEFO" &&
      !c.indexDerivative &&
      c.underlyingId &&
      c.underlyingId !== "-1"
    ) {
      ref = byId.get(c.underlyingId);
      if (ref?.kind !== "EQ") continue;
    } else
      ref = bySymbol.get((c.indexDerivative ? "INDEX:" : "EQ:") + c.symbol);
    if (ref)
      selected.set(
        ref.key,
        ref.symbol === c.symbol ? ref : { ...ref, symbol: c.symbol },
      );
  }
  return [...selected.values()];
}
