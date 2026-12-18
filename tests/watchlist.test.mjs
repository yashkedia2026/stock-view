import test from "node:test";
import assert from "node:assert/strict";
import {
  initialView,
  nextSort,
  sectorFor,
  visibleRows,
} from "../lib/watchlist.ts";

function row(symbol, price, change, kind = "EQ", segment = "NSECM") {
  const item = {
    symbol,
    kind,
    segment,
    name: symbol === "TCS" ? "Tata Consultancy Services" : symbol,
  };
  return {
    item,
    sector: sectorFor(item),
    label: kind === "FUT" ? "29 Dec 26 FUT" : item.name,
    quote: price == null ? undefined : { price, change },
  };
}
const rows = [
  row("TCS", 2600, 1),
  row("UNKNOWN"),
  row("SBIN", 900, -2),
  row("ITC", 310, 0),
  row("INFY", 1100, 3),
];
const names = (patch, source = rows) =>
  visibleRows(source, { ...initialView, ...patch }).map((r) => r.item.symbol);

test("sort cycles preserve saved order, keep missing quotes last and distinguish zero", () => {
  for (const [column, first, reverse] of [
    [
      "change",
      ["INFY", "TCS", "ITC", "SBIN", "UNKNOWN"],
      ["SBIN", "ITC", "TCS", "INFY", "UNKNOWN"],
    ],
    [
      "price",
      ["TCS", "INFY", "SBIN", "ITC", "UNKNOWN"],
      ["ITC", "SBIN", "INFY", "TCS", "UNKNOWN"],
    ],
    [
      "symbol",
      ["INFY", "ITC", "SBIN", "TCS", "UNKNOWN"],
      ["UNKNOWN", "TCS", "SBIN", "ITC", "INFY"],
    ],
  ]) {
    let sort = nextSort(null, column);
    assert.deepEqual(names({ sort }), first);
    sort = nextSort(sort, column);
    assert.deepEqual(names({ sort }), reverse);
    sort = nextSort(sort, column);
    assert.equal(sort, null);
    assert.deepEqual(names({ sort }), [
      "TCS",
      "UNKNOWN",
      "SBIN",
      "ITC",
      "INFY",
    ]);
  }
  assert.deepEqual(names({ movement: "Unchanged" }), ["ITC"]);
  assert.deepEqual(names({ movement: "Losers" }), ["SBIN"]);
});
test("watchlist search, movement, type and sector intersect as quotes change", () => {
  const sector = "Information Technology";
  const view = {
    type: "Equities",
    sector,
    movement: "Gainers",
    sort: nextSort(null, "change"),
  };
  assert.deepEqual(names(view), ["INFY", "TCS"]);
  assert.deepEqual(names({ ...view, query: "  taTa serVices " }), ["TCS"]);
  assert.deepEqual(names(view, [row("TCS", 2555, -1), ...rows.slice(1)]), [
    "INFY",
  ]);
  assert.deepEqual(names({ ...view, sector: "Financial Services" }), []);
});
test("stock derivatives inherit their sector, with distinct fallbacks for unmapped stocks, indices and MCX", () => {
  const list = [
    row("TCS", 20, 1, "CE", "NSEFO"),
    row("INFY", 10, -1, "PE", "NSEFO"),
    row("TCS", 2500, 1, "FUT", "NSEFO"),
    row("NIFTY", 100, 1, "INDEX"),
    row("GOLD", 120000, 1, "FUT", "MCXFO"),
    row("UNKNOWN"),
  ];
  assert.deepEqual(
    names({ sector: "Information Technology", type: "Options" }, list),
    ["TCS", "INFY"],
  );
  assert.deepEqual(names({ type: "Futures", query: "TCS Dec" }, list), ["TCS"]);
  assert.deepEqual(names({ type: "Indices" }, list), ["NIFTY"]);
  assert.deepEqual(names({ type: "MCX" }, list), ["GOLD"]);
  assert.deepEqual(names({ sector: "No sector" }, list), ["NIFTY", "GOLD"]);
  assert.deepEqual(names({ sector: "Unclassified" }, list), ["UNKNOWN"]);
});
