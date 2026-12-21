import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCash,
  parseIndices,
  findInstruments,
  searchSegments,
} from "../lib/directory.ts";
import { parseDerivative } from "../lib/contracts.ts";
import { initialView, visibleRows } from "../lib/watchlist.ts";
import { hasOpenInterest, parseOpenInterest } from "../lib/open-interest.ts";
import { contractDisplay, preferences } from "../lib/display.ts";
import { derivativesFor } from "../lib/market.ts";
import { optionDirectory } from "../lib/option-chain.ts";

test("indices are independent of the 80-result limit and use segment-specific IDs", () => {
  const nse = parseIndices("NSECM", [
    "NIFTY 50_26000",
    "NIFTY BANK_26001",
    "INDIA VIX_26002",
    "NIFTY IT_26003",
    "NIFTY SMLCAP 100_26028",
    "NIFTY BANK_26001",
    null,
    "bad",
    ...Array.from({ length: 110 }, (_, i) => "Other_Index_" + (26130 + i)),
  ]);
  const bse = parseIndices("BSECM", [
    "SENSEX_26065",
    "BANKEX_26118",
    "SNSX60_26130",
    "SNSX50_26067",
  ]);
  const all = [...nse, ...bse];
  assert.equal(nse.length, 115);
  assert.equal(findInstruments(all, "", "INDEX").length, 119);
  assert.equal(new Set(all.map((i) => i.key)).size, 119);
  assert.equal(nse[0].symbol, "NIFTY");
  assert.equal(nse[1].symbol, "BANKNIFTY");
  for (const [name, key] of Object.entries({
    NiftyIT: "NSECM-26003",
    "India VIX": "NSECM-26002",
    "Bank Nifty": "NSECM-26001",
    "Nifty Smallcap 100": "NSECM-26028",
    SENSEX: "BSECM-26065",
    sensex50: "BSECM-26067",
  }))
    assert.equal(findInstruments(all, name, "INDEX")[0].key, key);
});

test("search selects only the requested exchange and instrument type", () => {
  assert.deepEqual(searchSegments("INDEX", "All"), ["NSECM", "BSECM", "MCXFO"]);
  assert.deepEqual(searchSegments("EQ", "BSE"), ["BSECM"]);
  assert.deepEqual(searchSegments("FUT", "BSE"), ["BSEFO"]);
  assert.deepEqual(searchSegments("OPT", "MCX"), ["MCXFO"]);
  assert.deepEqual(searchSegments("INDEX", "MCX"), ["MCXFO"]);
  assert.deepEqual(searchSegments("All", "NSE"), ["NSECM", "NSEFO", "NSECO"]);
});

test("BSE equities stay distinct from NSE shares, bonds and spot indices", () => {
  const row =
    "BSECM|500325|8|RELIANCE|RELIANCE-A|A|RELIANCE-A|11100100500325".split("|");
  const bse = parseCash(row, "BSECM");
  const nse = parseCash(
    ["NSECM", "2885", "8", "RELIANCE", "RELIANCE-EQ", "EQ"],
    "NSECM",
  );
  assert.equal(bse.contractId, "11100100500325");
  assert.equal(parseCash(row, "NSECM"), undefined);
  for (const group of ["F", "G", "SPOT"])
    assert.equal(parseCash([...row.slice(0, 5), group], "BSECM"), undefined);
  const items = [nse, bse];
  assert.equal(findInstruments(items, "RELIANCE", "EQ").length, 2);
  assert.deepEqual(findInstruments(items, "500325", "All"), [bse]);
  assert.deepEqual(findInstruments(items, "BSE reliance", "EQ"), [bse]);
  const rows = items.map((item) => ({
    item,
    label: item.symbol,
    sector: "Energy",
  }));
  assert.deepEqual(
    visibleRows(rows, { ...initialView, type: "Equities", exchange: "BSE" }),
    [rows[1]],
  );
  assert.deepEqual(visibleRows(rows, { ...initialView, query: "500325" }), [
    rows[1],
  ]);
});

test("BSE index and stock series parse while calendar spreads stay excluded", () => {
  const make = (id, type, series, side = "3") =>
    parseDerivative(
      [
        "BSEFO",
        String(id),
        String(type),
        "SENSEX",
        "contract",
        series,
        "",
        "id",
        "",
        "",
        "",
        "",
        "20",
        "1",
        "-1",
        "SENSEX",
        "2026-12-24T00:00:00",
        "83000",
        side,
      ],
      "BSEFO",
      "2026-12-21",
    );
  assert.equal(make(1, 4, "IF"), undefined);
  assert.equal(make(2, 4, "SF"), undefined);
  assert.equal(make(3, 1, "SF").indexDerivative, false);
  assert.equal(make(4, 2, "SO").kind, "CE");
  assert.equal(make(4, 2, "IO", "4").kind, "PE");
  assert.equal(make(5, 2, "IF"), undefined);
  assert.equal(derivativesFor("BSECM"), "BSEFO");
  assert.equal(derivativesFor("NSECM"), "NSEFO");
  const [chain] = optionDirectory(
    [make(1, 1, "IF"), make(2, 2, "IO"), make(3, 2, "IO", "4")],
    "SENSEX",
    "BSECM-26065",
  );
  assert.equal(chain.future, "BSEFO-1");
  assert.equal(chain.indexDerivative, true);
  assert.equal(chain.lotSize, 20);
  assert.deepEqual(chain.strikes, [
    { strike: 83000, CE: "BSEFO-2", PE: "BSEFO-3" },
  ]);
});

test("BSE OI uses quantity, its own segment and its unshifted timestamp", () => {
  const key = "BSEFO-824209";
  const entry = {
    ExchangeSegment: 12,
    ExchangeInstrumentID: 824209,
    ExchangeTimeStamp: 1797869036,
    OpenInterest: 744860,
  };
  assert.deepEqual(
    parseOpenInterest(
      [entry, { ...entry, ExchangeSegment: 2, OpenInterest: 1 }],
      [key],
    ),
    { [key]: { value: 744860, updated: 1797869036 } },
  );
  const item = { segment: "BSEFO", kind: "PE", lotSize: 20 };
  assert.ok(hasOpenInterest(item));
  assert.ok(!hasOpenInterest({ segment: "BSECM", kind: "INDEX" }));
  assert.equal(
    contractDisplay(
      item,
      preferences({ unit: "Lots", format: "Absolute" }),
    ).format(744860),
    "37,243",
  );
});
