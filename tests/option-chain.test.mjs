import assert from "node:assert/strict";
import test from "node:test";
import {
  chainRows,
  maxPain,
  maxPainSummary,
  estimateGreeks,
  impliedGreeks,
  minuteAt,
  nearest,
  optionDirectory,
  parseMinutes,
  totals,
} from "../lib/option-chain.ts";

test("max pain uses complete call and put OI and returns the minimum payout strike", () => {
  const rows = [
    { strike: 90, call: { oi: 10 }, put: { oi: 1 } },
    { strike: 100, call: { oi: 1 }, put: { oi: 1 } },
    { strike: 110, call: { oi: 1 }, put: { oi: 10 } },
  ];
  assert.equal(maxPain(rows), 100);
  assert.equal(maxPain([{ strike: 1, call: { oi: 3 }, put: {} }]), undefined);
});

test("max pain includes outer strikes and rejects incomplete chains", () => {
  const strikes = [90, 100, 110, 150].map((strike) => ({
    strike,
    CE: "C" + strike,
    PE: "P" + strike,
  }));
  const interest = {},
    history = {};
  for (const { CE, PE } of strikes) {
    interest[CE] = { value: 1, updated: 180 };
    interest[PE] = { value: PE === "P150" ? 50 : 1, updated: 180 };
    history[CE] = [[60, 2, CE === "C90" ? 50 : 1]];
    history[PE] = [[60, 2, 1]];
  }
  const rows = (time) =>
    chainRows(strikes, { interest, quotes: {} }, history, 60, time);
  assert.equal(maxPain(rows().slice(0, 3)), 100);
  assert.equal(maxPain(rows().reverse()), 150);
  assert.equal(maxPain(rows(60)), 90);
  assert.equal(maxPain(rows(120)), undefined);
  delete interest.P150;
  assert.equal(maxPain(rows()), undefined);
});

test("estimated Max Pain uses reported legs and updates as missing OI arrives", () => {
  const rows = [
    { strike: 90, call: {}, put: { oi: 0 } },
    { strike: 100, call: { oi: 2 }, put: { oi: 2 } },
    { strike: 110, call: {}, put: { oi: 20 } },
  ];
  assert.deepEqual(maxPainSummary(rows), { strike: 110, estimated: true });
  // The recovered call changes the minimum while another leg is still missing.
  rows[0].call.oi = 21;
  assert.deepEqual(maxPainSummary(rows), { strike: 100, estimated: true });
  rows[2].call.oi = 0;
  assert.deepEqual(maxPainSummary(rows), { strike: 100, estimated: false });
});

test("a missing strike marks the full expiry estimate, and no OI gives no marker", () => {
  const missing = { strike: 100, call: {}, put: {} };
  assert.equal(maxPainSummary([missing]), undefined);
  assert.equal(
    maxPainSummary([missing, { strike: 110, call: { oi: 0 }, put: { oi: 0 } }]),
    undefined,
  );
  assert.deepEqual(
    maxPainSummary([
      missing,
      { strike: 110, call: { oi: 8 }, put: { oi: 10 } },
    ]),
    { strike: 110, estimated: true },
  );
});

test("max pain chooses the lower of tied strikes and ignores empty expiries", () => {
  const row = (strike, c, p) => ({ strike, call: { oi: c }, put: { oi: p } });
  assert.equal(maxPain([row(130, 0, 5), row(90, 5, 0)]), 90);
  assert.equal(maxPain([row(90, 0, 0), row(110, 0, 0)]), undefined);
});

test("recovers per-leg implied volatility and model Greeks from option prices", () => {
  const call = impliedGreeks("call", 10.450583572, 100, 100, 1, 5);
  const put = impliedGreeks("put", 5.573526022, 100, 100, 1, 5);
  assert.ok(Math.abs(call.iv - 20) < 0.001);
  assert.ok(Math.abs(put.iv - 20) < 0.001);
  assert.ok(Math.abs(call.delta - 0.63683) < 0.00001);
  assert.ok(Math.abs(put.delta + 0.36317) < 0.00001);
  const higherIV = impliedGreeks("call", 11.923538, 100, 100, 1, 0);
  assert.ok(Math.abs(higherIV.iv - 30) < 0.001);
  const future = impliedGreeks("call", 7.577082146, 100, 100, 1, 5, true);
  assert.ok(Math.abs(future.iv - 20) < 0.001);
  assert.ok(Math.abs(future.delta - 0.5135) < 0.00001);
});

test("IV has no constant fallback for missing prices, impossible quotes or expired options", () => {
  for (const price of [undefined, NaN, 0, -1, 5, 10, 110]) {
    assert.equal(impliedGreeks("call", price, 110, 100, 1, 0), undefined);
    assert.equal(impliedGreeks("put", price, 100, 110, 1, 0), undefined);
  }
  assert.equal(impliedGreeks("put", 5, 100, 100, 0, 5), undefined);
  assert.equal(impliedGreeks("call", 5, undefined, 100, 1, 5), undefined);
});

test("estimated Black-Scholes Greeks are finite and call/put deltas differ", () => {
  const call = estimateGreeks("call", 100, 100, 0.25, 6.5, 20);
  const put = estimateGreeks("put", 100, 100, 0.25, 6.5, 20);
  assert.ok(call && put && call.delta > 0 && put.delta < 0);
  assert.ok(call.gamma > 0 && call.vega > 0 && Number.isFinite(call.theta));
  assert.equal(estimateGreeks("call", 100, 100, 0, 6.5, 20), undefined);
});

const option = {
  symbol: "NIFTY",
  kind: "CE",
  strike: 25000,
  expiry: "2026-12-22",
  segment: "NSEFO",
  key: "C",
  lotSize: 65,
};
const future = {
  ...option,
  kind: "FUT",
  key: "F",
  instrumentType: 1,
  expiry: "2026-12-29",
};

test("groups each NSE expiry by numeric strike, pairs sides and matches the next outright future", () => {
  const result = optionDirectory(
    [
      { ...option, strike: 25100, key: "B" },
      { ...option, expiry: "2026-12-29", key: "D" },
      { ...option, symbol: "BANKNIFTY", key: "Z" },
      option,
      { ...option, kind: "PE", key: "P" },
      { ...future, expiry: "2026-12-15", key: "PREV" },
      future,
    ],
    "NIFTY",
    "NSECM-26000",
  );
  assert.deepEqual(
    result.map((r) => r.date),
    ["2026-12-22", "2026-12-29"],
  );
  assert.deepEqual(result[0].strikes, [
    { strike: 25000, CE: "C", PE: "P" },
    { strike: 25100, CE: "B" },
  ]);
  assert.equal(result[0].future, "F");
  assert.equal(result[0].spot, "NSECM-26000");
  assert.equal(nearest(result[0].strikes, 25057), 1);
  assert.equal(nearest(result[0].strikes, 24999), 0);
  assert.deepEqual(optionDirectory([option], "RELIANCE"), []);
});

test("MCX selects the linked future by contract ID even across months", () => {
  const mcx = { symbol: "GOLD", segment: "MCXFO" };
  const result = optionDirectory(
    [
      { ...option, ...mcx, underlyingId: "702" },
      { ...future, ...mcx, contractId: "701" },
      {
        ...future,
        ...mcx,
        contractId: "702",
        key: "NEXT",
        expiry: "2027-01-05",
      },
    ],
    "GOLD",
  );
  assert.equal(result[0].future, "NEXT");
  assert.equal(result[0].spot, undefined);
});

test("minute parsing keeps zero vs missing OI and never fills gaps with older trades", () => {
  const points = parseMinutes(
    "119|1|1|1|1|1|42,179|2|2|2|2|1|0,239|2|2|2|3|1||,359|1|1|1|1|1|45",
    120,
    300,
  );
  assert.deepEqual(points, [
    [120, 2, 0],
    [180, 3, null],
  ]);
  assert.equal(minuteAt(points, 240), undefined);
});
const strikes = [{ strike: 100, CE: "C", PE: "P" }];
const snapshot = {
  interest: { C: { value: 120, updated: 185 }, P: { value: 60, updated: 190 } },
  quotes: { C: { price: 12 }, P: { price: 7 } },
};
const history = {
  C: [
    [60, 10, 100],
    [120, 11, 110],
  ],
  P: [
    [60, 9, 90],
    [120, 8, 55],
  ],
};
test("replay uses only the selected minute and live changes use a valid reference", () => {
  const live = chainRows(strikes, snapshot, history, 60);
  assert.deepEqual(live[0].call, { oi: 120, price: 12, change: 20 });
  assert.equal(live[0].put.change, -30);
  assert.equal(live[0].pcr, 0.5);
  const replay = chainRows(strikes, snapshot, history, 60, 120);
  assert.deepEqual(replay[0].put, { oi: 55, price: 8, change: -35 });
  assert.equal(
    chainRows(strikes, snapshot, history, 60, 180)[0].call.oi,
    undefined,
  );
  assert.equal(
    chainRows(strikes, snapshot, { C: [[240, 5, 42]] }, 240)[0].call.change,
    undefined,
  );
});
test("range PCR uses summed OI, withholding partial and zero-denominator ratios", () => {
  const rows = chainRows(strikes, snapshot, history, 60);
  assert.deepEqual(totals([...rows, { call: { oi: 30 }, put: { oi: 90 } }]), {
    calls: 150,
    puts: 150,
    ratio: 1,
  });
  assert.equal(
    totals([...rows, { call: { oi: 1 }, put: {} }]).ratio,
    undefined,
  );
  assert.equal(totals([{ call: { oi: 0 }, put: { oi: 10 } }]).ratio, undefined);
  assert.equal(totals([{ call: { oi: 10 }, put: { oi: 0 } }]).ratio, 0);
});
