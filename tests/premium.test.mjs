import test from "node:test";
import assert from "node:assert/strict";
import {
  atm,
  fixedATM,
  join,
  bars,
  movement,
  quotedFuture,
  syntheticMinutes,
} from "../lib/premium.ts";
import { parseMinutes } from "../lib/option-chain.ts";
const chain = {
  date: "2026-12-24",
  spot: "S",
  strikes: [
    { strike: 100, CE: "C", PE: "P" },
    { strike: 110, CE: "D", PE: "Q" },
    { strike: 120, CE: "X" },
  ],
};
const pair = { expiry: chain.date, call: 100, put: 100, follow: false };
const data = {
  S: [
    [60, 101],
    [120, 103],
    [180, 120],
  ],
  C: [
    [60, 84, 2, 1],
    [120, 88, 3, 3],
    [180, 85, 4, 2],
  ],
  P: [
    [60, 76, 3, 2],
    [120, 74, null, 2],
    [180, 70, 3, 1],
  ],
  D: [[180, 50, 1, 1]],
  Q: [[180, 60, 2, 1]],
};
test("pair matches exact minutes and expiry, preserves volume, null OI and per-leg VWAP", () => {
  const r = join(chain, pair, data);
  assert.deepEqual(
    r.map((s) => s.premium),
    [160, 162, 155],
  );
  assert.equal(r[0].oi, 5);
  assert.equal(r[1].oi, undefined);
  assert.equal(r[1].vwap, 162);
  assert.equal(r[0].synthetic, 108);
  assert.equal(join(chain, { ...pair, expiry: "other" }, data).length, 0);
  assert.equal(join(chain, { ...pair, put: 110 }, data)[0].premium, 145);
  assert.deepEqual(parseMinutes("60|1|2|1|84|99|3", 0, 120, true), [
    [60, 84, 3, 99],
  ]);
});
test("missing legs break bars and prevent stale signals", () => {
  const gap = join(chain, pair, { ...data, P: [data.P[0], data.P[2]] });
  assert.deepEqual(
    gap.map((r) => r.time),
    [60, 180],
  );
  assert.equal(movement(gap, 1), undefined);
  assert.equal(bars(gap, 5)[1].breakBefore, true);
  assert.equal(join(chain, pair, { ...data, P: [] }).length, 0);
});
// At 60 and 120, parity points up from the 100 seed. At 180 the
// underlying moves up to the 110 seed, whose parity price points back down.
const rolling = {
  ...data,
  D: [[60, 80, 2, 1], [120, 84, 3, 3], ...data.D],
  Q: [[60, 80, 3, 2], [120, 78, 5, 2], ...data.Q],
};
test("ATM changes split sampled candles, cannot produce a premium move", () => {
  const follow = join(chain, { ...pair, follow: true }, rolling);
  assert.deepEqual(
    follow.map((r) => r.call),
    [110, 110, 100],
  );
  assert.equal(movement(follow, 1), undefined);
  const candle = bars(follow, 5);
  assert.equal(candle.length, 2);
  assert.deepEqual(
    [candle[0].open, candle[0].high, candle[0].low, candle[0].close.premium],
    [160, 162, 160, 162],
  );
  const move = movement(follow.slice(0, 2), 1);
  assert.deepEqual(
    [move.delta, move.percent, move.ce, move.pe],
    [2, 1.25, 4, -2],
  );
});
test("synthetic ATM uses synchronized spot ATM legs and skips zero-volume minutes", () => {
  const config = { ...pair, follow: true };
  const feed = { ...data, D: [[60, 70, 2, 4]], Q: [[60, 66, 2, 4]] };
  assert.equal(join(chain, config, feed)[0].call, 110);
  assert.equal(join(chain, config, { ...feed, C: [[60, 84, 2, 0]] }).length, 0);
});
test("OI change requires consecutive observations of the same pair", () => {
  const rows = join(chain, { ...pair, follow: true }, rolling);
  assert.deepEqual(
    rows.map((r) => r.oiChange),
    [undefined, 3, undefined],
  );
});

test("ATM locks to the nearest paired strike using the synthetic future", () => {
  const seed = atm(chain, 101);
  const quotes = {
    C: { price: 84, updated: 60 },
    P: { price: 76, updated: 60 },
  };
  const future = quotedFuture(seed, quotes, 61);
  assert.equal(future, 108);
  assert.equal(fixedATM(chain, future, "ABC").call, 110);
  assert.equal(atm(chain, 119).strike, 110);
  assert.equal(atm(chain, 105).strike, 100);
  for (const P of [
    undefined,
    { price: 0, updated: 60 },
    { price: 76, updated: 53 },
  ]) {
    assert.equal(quotedFuture(seed, { ...quotes, P }, 61), undefined);
  }
  assert.equal(quotedFuture(seed, quotes, 76), undefined);
  assert.equal(
    quotedFuture(seed, { ...quotes, P: { price: 200, updated: 60 } }, 61),
    undefined,
  );
});
test("replay uses only synchronized seed closes and never reselects a fixed pair", () => {
  assert.deepEqual(
    [...syntheticMinutes(chain, rolling)],
    [
      [60, 108],
      [120, 114],
      [180, 100],
    ],
  );
  const fixed = join(chain, pair, rolling);
  assert.deepEqual(
    fixed.map((r) => r.call),
    [100, 100, 100],
  );
  assert.equal(fixed[2].atmReference, 100);
  assert.equal(fixed[2].synthetic, 115);
  const broken = {
    ...rolling,
    P: [
      [60, 76, 3, 0],
      [120, 0, 5, 1],
    ],
    Q: [],
  };
  assert.deepEqual(join(chain, { ...pair, follow: true }, broken), []);
});
