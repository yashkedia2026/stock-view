import test from "node:test";
import assert from "node:assert/strict";
import { optionUnderlyings } from "../lib/directory.ts";
import { fixedATM, join, recentMovement } from "../lib/premium.ts";
import {
  toggleMember,
  savePair,
  updateMatch,
  premiumTone,
} from "../lib/trading-workspace.ts";
const cash = {
  key: "NSECM-1",
  kind: "EQ",
  symbol: "ABC",
  segment: "NSECM",
  contractId: "70",
};
const expiry = "2026-12-29";
const chain = {
  date: expiry,
  spot: cash.key,
  strikes: [
    { strike: 100, CE: "C", PE: "P" },
    { strike: 110, CE: "D", PE: "Q" },
    { strike: 120, CE: "E" },
  ],
};
function contracts(fields) {
  return ["CE", "PE"].map((kind, i) => ({
    symbol: "ABC",
    segment: "NSEFO",
    kind,
    strike: 100,
    key: "NSEFO-" + (i + 1),
    expiry,
    ...fields,
  }));
}
test("options search needs two sides at one expiry, strike and underlying", () => {
  const [c, p] = contracts({});
  assert.deepEqual(optionUnderlyings([c, p], [cash]), [cash]);
  for (const mismatch of [
    { expiry: "2026-12-30" },
    { strike: 200 },
    { underlyingId: "80" },
    { symbol: "XYZ" },
  ])
    assert.deepEqual(optionUnderlyings([c, { ...p, ...mismatch }], [cash]), []);
  const idx = { ...cash, kind: "INDEX", symbol: "OTHER", key: "NSECM-3" };
  assert.deepEqual(
    optionUnderlyings(contracts({ symbol: "OTHER", indexDerivative: true }), [
      idx,
    ]),
    [idx],
  );
});
test("BSE master ID and MCX future ID disambiguate ticker and expiry", () => {
  const stock = { ...cash, segment: "BSECM", symbol: "ABC-EQ", key: "BSECM-1" };
  const bse = contracts({ segment: "BSEFO", underlyingId: "70" });
  assert.deepEqual(optionUnderlyings(bse, [stock]), [
    { ...stock, symbol: "ABC" },
  ]);
  const future = {
    ...cash,
    segment: "MCXFO",
    kind: "FUT",
    instrumentType: 1,
    key: "MCXFO-11",
    expiry,
  };
  const mcx = contracts({ segment: "MCXFO", underlyingId: "70" });
  assert.deepEqual(optionUnderlyings(mcx, [future]), [future]);
  assert.deepEqual(
    optionUnderlyings(mcx, [{ ...future, contractId: "71" }]),
    [],
  );
});
test("a fixed ATM pair stays fixed, explicit dynamic tracking uses the future if spot is absent", () => {
  const pair = fixedATM(chain, 101, "ABC");
  assert.equal(pair.follow, false);
  for (const price of [0, -1, NaN, undefined])
    assert.equal(fixedATM(chain, price, "ABC"), undefined);
  const data = {
    F: [
      [60, 100],
      [120, 116],
    ],
    C: [
      [60, 4],
      [120, 6],
    ],
    P: [
      [60, 3],
      [120, 3],
    ],
    D: [[120, 2]],
    Q: [[120, 3]],
  };
  const mcx = { ...chain, spot: undefined, future: "F" };
  const fixed = join(mcx, pair, data),
    dynamic = join(mcx, { ...pair, follow: true }, data);
  assert.deepEqual(
    fixed.map((r) => r.call),
    [100, 100],
  );
  assert.deepEqual(
    dynamic.map((r) => r.call),
    [100, 110],
  );
  assert.equal(recentMovement(fixed, 1, 180).delta, 2);
  assert.equal(recentMovement(dynamic, 1, 180), undefined);
  assert.equal(recentMovement(fixed, 1, 290), undefined);
  assert.equal(recentMovement(fixed, 1, 165), undefined);
});
test("watchlist stores fixed and dynamic pairs independently, including venue, last match and expiry", () => {
  const l = fixedATM(chain, 101, "ABC");
  let pairs = savePair([], cash, l, 60);
  pairs = savePair(pairs, cash, { ...l, follow: true }, 120);
  pairs = savePair(pairs, { ...cash, key: "BSECM-1" }, l);
  pairs = savePair(pairs, cash, { ...l, expiry: "2026-12-30" });
  pairs = JSON.parse(JSON.stringify(pairs));
  const next = updateMatch(pairs, cash.key, l, 180);
  assert.equal(next.length, 4);
  assert.deepEqual(
    next.map((p) => p.matched),
    [undefined, undefined, 120, 180],
  );
  assert.equal(updateMatch(next, cash.key, l, 120), next);
  assert.equal(savePair(next, cash, l).length, 4);
  assert.deepEqual(toggleMember(toggleMember([], cash), cash), []);
});
test("seller colours invert direction without changing signed values", () => {
  assert.equal(premiumTone(4, "standard"), "rise");
  assert.equal(premiumTone(-4, "buyer"), "fall");
  assert.equal(premiumTone(-4, "seller"), "rise");
  assert.equal(premiumTone(0, "seller"), "");
});
