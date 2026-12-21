import assert from "node:assert/strict";
import test from "node:test";
import { countListing, coverageChanges } from "../lib/coverage.ts";
import {
  parseCash,
  parseCommodityIndex,
  findInstruments,
  searchPage,
  searchSegments,
} from "../lib/directory.ts";
import { parseDerivative } from "../lib/contracts.ts";
import { optionDirectory } from "../lib/option-chain.ts";
import { parseOpenInterest, hasOpenInterest } from "../lib/open-interest.ts";
import { quoteTime, exchangeOf } from "../lib/market.ts";
import { contractDisplay, preferences } from "../lib/display.ts";
import { initialView, visibleRows } from "../lib/watchlist.ts";
import { excelDirectory } from "../lib/excel.ts";

test("NSE cash series stay distinct and don't expand the Excel feed", () => {
  const groups = {
    EQ: "EQ",
    BE: "BE",
    BZ: "BZ",
    IT: "IT",
    E1: "PP",
    SM: "SME",
    ST: "SME",
    SZ: "SME",
    IV: "InvIT",
    RR: "REIT",
    GB: "SGB",
  };
  const items = Object.entries(groups).map(([series, kind], i) => {
    const fields = ["NSECM", String(i), "8", "TEST", "", "" + series];
    fields[15] = "INE" + String(i).padStart(9, "0");
    const item = parseCash(fields, "NSECM");
    assert.equal(item.kind, kind);
    assert.equal(item.series, series);
    return item;
  });
  assert.equal(
    parseCash(["NSECM", "222", "8", "TEST", "", "N1"], "NSECM"),
    undefined,
  );
  assert.equal(findInstruments(items, "", "EQ").length, 8);
  assert.equal(findInstruments(items, "", "SME").length, 3);
  assert.equal(findInstruments(items, "sovereign gold", "All")[0].kind, "SGB");
  assert.equal(findInstruments(items, items[4].isin, "All")[0].series, "E1");
  assert.equal(excelDirectory(items, "ALL_EQ").unique.length, 1);
  const rows = items.map((item) => ({ item }));
  for (const [type, n] of [
    ["Equities", 8],
    ["SME", 3],
    ["Gold bonds", 1],
    ["REITs", 1],
    ["InvITs", 1],
  ])
    assert.equal(visibleRows(rows, { ...initialView, type }).length, n);
});

test("a stable sort and page boundaries let users reach every match once", () => {
  const items = Array.from({ length: 161 }, (_, i) => ({
    key: "NSECO-" + i,
    segment: "NSECO",
    kind: "CE",
    symbol: "GOLD",
    strike: 500,
    name: "Gold",
    expiry: "2027-01-01",
  }));
  const sorted = findInstruments(items, "", "CO");
  const reversed = findInstruments(items.reverse(), "gold", "OPT");
  const pages = [
    searchPage(sorted, 1),
    searchPage(reversed, 2),
    searchPage(sorted, 3, true),
  ];
  assert.deepEqual(
    pages.flatMap((p) => p.items),
    sorted,
  );
  assert.equal(pages[2].partial, true);
  assert.equal(pages[2].total, 161);
  assert.equal(searchPage(sorted, 40).page, 3);
  assert.deepEqual(searchPage([], 1), {
    items: [],
    total: 0,
    pages: 1,
    page: 1,
    partial: false,
  });
  assert.deepEqual(searchSegments("CO", "NSE"), ["NSECO"]);
  assert.deepEqual(searchSegments("CO", "BSE"), []);
});

test("MCX index quotes and index option chains use the index's own identity", () => {
  const index = parseCommodityIndex([
    "MCXFO",
    "568",
    "16",
    "MCXBULLDEX",
    "",
    "INDEX",
    "",
    "123",
  ]);
  assert.equal(quoteTime(1797850087761696300), 1797850087 + 19800);
  assert.equal(
    findInstruments([index], "bullion", "INDEX")[0].key,
    "MCXFO-568",
  );
  assert.equal(hasOpenInterest(index), false);
  const call = {
    kind: "CE",
    key: "MCXFO-1",
    expiry: "2027-01-01",
    segment: "MCXFO",
    symbol: index.symbol,
    indexDerivative: true,
    underlyingId: "123",
    strike: 100,
  };
  const [chain] = optionDirectory([index, call], index.symbol);
  assert.equal(chain.spot, index.key);
  assert.equal(chain.future, undefined);
});

test("NSE commodity options use matching futures, timestamps and native trading lots", () => {
  const make = (id, type, series, expiry, underlying = "98") =>
    parseDerivative(
      [
        "NSECO",
        String(id),
        String(type),
        "GOLD",
        "Gold",
        series,
        "",
        String(id),
        "",
        "",
        "",
        "",
        "1",
        "100",
        underlying,
        "",
        expiry,
        "500",
        "3",
      ],
      "NSECO",
      "2026-12-21",
    );
  const call = make(1, 2, "OPTFUT", "2027-01-02");
  const contracts = [
    call,
    make(2, 1, "FUTBLN", "2027-01-01"),
    make(3, 1, "FUTBLN", "2027-01-03", "other"),
    make(4, 1, "FUTBLN", "2027-01-06"),
    make(5, 1, "FUTBLN", "2027-01-05"),
  ];
  assert.equal(optionDirectory(contracts, "GOLD")[0].future, "NSECO-5");
  assert.equal(exchangeOf(call.segment), "NSE COM");
  assert.equal(hasOpenInterest(call), true);
  assert.equal(
    contractDisplay(call, preferences({ unit: "Qty" })).unit,
    "Lots",
  );
  assert.deepEqual(
    parseOpenInterest(
      [
        {
          ExchangeSegment: 4,
          ExchangeInstrumentID: 1,
          ExchangeTimeStamp: 1482310000,
          OpenInterest: 38,
        },
      ],
      ["NSECO-1"],
    ),
    { "NSECO-1": { value: 38, updated: 1482310000 + 315532800 } },
  );
});

test("daily coverage separates known exclusions from new omissions and disappearing series", () => {
  const old = {},
    next = {};
  for (const report of [old, next]) {
    countListing(report, "NSECM", "8", "N1", false);
    countListing(report, "NSECM", "8", "EQ", true, 200);
  }
  countListing(old, "MCXFO", "16", "INDEX", true, 12);
  countListing(next, "NSECM", "8", "EQ", false);
  countListing(next, "NSECM", "8", "ZZ", false);
  assert.deepEqual(coverageChanges(old), []);
  const fewer = { ...old, "MCXFO/16/INDEX": { included: 11, skipped: 0 } };
  assert.deepEqual(coverageChanges(fewer, old), [
    "Index count fell for MCXFO/16/INDEX from 12 to 11",
  ]);
  assert.deepEqual(coverageChanges(next, old), [
    "Partially skipped NSECM/8/EQ",
    "New skipped series NSECM/8/ZZ",
    "No longer included MCXFO/16/INDEX",
  ]);
});
