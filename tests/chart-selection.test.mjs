import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesUnderlying,
  remember,
  selectChart,
  toggleChartLink,
} from "../lib/chart-selection.ts";

const nifty = {
  key: "NSECM-26000",
  name: "Nifty 50",
  symbol: "NIFTY",
  kind: "INDEX",
  segment: "NSECM",
};
const sensex = {
  key: "BSECM-26065",
  name: "Sensex",
  symbol: "SENSEX",
  kind: "INDEX",
  segment: "BSECM",
};
const price = {
  key: "NSECM-12",
  symbol: "SENSEX",
  kind: "EQ",
  segment: "NSECM",
};
const empty = { active: nifty, list: [], interval: "5m", range: "Today" };

test("linked selection follows explicit options picks and leaves the watchlist empty", () => {
  const next = selectChart(empty, "straddle", sensex, true);
  assert.equal(next.active, sensex);
  assert.equal(next.selection.optionInstrument, sensex);
  assert.equal(next.selection.optionSource, sensex.key);
  assert.deepEqual(next.list, []);
  assert.deepEqual(next.selection.optionsRecent, [sensex]);
});

test("independent views retain their own instrument and relink from the visible view", () => {
  const linked = selectChart(empty, "straddle", sensex, true);
  const off = toggleChartLink(linked, "straddle", sensex);
  const next = selectChart(off, "price", price);
  assert.equal(next.selection.linked, false);
  assert.equal(next.active, sensex);
  assert.equal(next.selection.views.price, price);
  assert.equal(next.selection.views.straddle, sensex);
  const on = toggleChartLink(next, "price", price);
  assert.equal(on.selection.linked, true);
  assert.equal(on.active, price);
  assert.equal(on.selection.optionInstrument, sensex);
  assert.equal(on.selection.optionSource, sensex.key);
});

test("contract resolutions use venue and type, including mapped commodity futures", () => {
  assert.ok(
    matchesUnderlying(
      { kind: "CE", symbol: "SENSEX", indexDerivative: true },
      sensex,
      "BSEFO",
    ),
  );
  assert.equal(
    matchesUnderlying(
      { kind: "CE", symbol: "SENSEX", indexDerivative: true },
      price,
      "BSEFO",
    ),
    false,
  );
  assert.ok(
    matchesUnderlying(
      { kind: "PE", symbol: "GOLD", underlyingId: "562" },
      { kind: "FUT", symbol: "GOLD", segment: "MCXFO", contractId: "562" },
      "MCXFO",
    ),
  );
  assert.equal(
    matchesUnderlying(
      { kind: "PE", symbol: "GOLD", underlyingId: "562" },
      { kind: "FUT", symbol: "GOLD", segment: "MCXFO", contractId: "563" },
      "MCXFO",
    ),
    false,
  );
});

test("recent selections deduplicate by instrument key and remain bounded", () => {
  assert.deepEqual(remember([sensex, nifty], nifty), [nifty, sensex]);
  const prior = Array.from({ length: 20 }, (_, index) => ({
    key: "NSECM-" + index,
  }));
  assert.equal(remember(prior, nifty).length, 15);
});
