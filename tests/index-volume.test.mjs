import { test } from "node:test";
import assert from "node:assert/strict";
import {
  indexBasket,
  readMembers,
  memberKeys,
  sumMatching,
  sessionTotal,
  minuteVolumes,
  dailyVolumes,
  mergeSession,
  archiveVolumes,
  closingVolumes,
} from "../lib/index-volume.ts";
import { periodStart, day } from "../lib/market.ts";
import { study, calculate, displayTraces } from "../lib/indicators.ts";

const today = Date.UTC(2026, 11, 22) / 1000,
  open = today + 33300;
const csv = (size) =>
  [
    "Company Name,Industry,Symbol,Series,ISIN Code",
    ...Array.from(
      { length: size },
      (_, i) =>
        '"Bank, Ltd",Finance,BANK' + i + ",EQ,INE" + String(i).padStart(9, "0"),
    ),
  ].join("\r\n");
test("only the two NSE spot indices use basket volume", () => {
  const index = { kind: "INDEX", symbol: "NIFTY", segment: "NSECM" };
  assert.equal(indexBasket(index), "NIFTY");
  assert.equal(indexBasket({ ...index, symbol: "BANKNIFTY" }), "BANKNIFTY");
  for (const changes of [
    { segment: "BSECM" },
    { kind: "FUT" },
    { symbol: "NIFTY 500" },
  ])
    assert.equal(indexBasket({ ...index, ...changes }), undefined);
});
test("an entire unique cash basket is required, including the right ISIN", () => {
  const members = readMembers(csv(14), "BANKNIFTY");
  assert.equal(readMembers(csv(50), "NIFTY").length, 50);
  const eq = members.map(({ ticker, isin }, i) => ({
    symbol: ticker,
    isin,
    key: "NSECM-" + i,
    segment: "NSECM",
    kind: "EQ",
    series: "EQ",
  }));
  assert.equal(
    memberKeys(members, [...eq, { ...eq[0], segment: "BSECM" }]).length,
    14,
  );
  assert.throws(() => memberKeys(members, eq.slice(1)));
  assert.throws(() => memberKeys(members, [...eq, eq[0]]));
  assert.throws(() =>
    memberKeys(members, [...eq.slice(1), { ...eq[0], isin: "WRONG" }]),
  );
  for (const bad of [
    csv(13),
    csv(14).replace("BANK1,", "BANK0,"),
    csv(14).replace("EQ", "BE"),
    "<html>",
  ])
    assert.throws(() => readMembers(bad, "BANKNIFTY"));
});
test("day totals sum shares, including a reported zero, and reject missing or stale sessions", () => {
  const A = { updated: open + 450, volume: 30 },
    B = { updated: open + 480, volume: 0 };
  const sum = (b) => sessionTotal(["A", "B"], { A, B: b }, today, open + 500);
  assert.deepEqual(sum(B), { shares: 30, asOf: A.updated });
  for (const b of [
    undefined,
    { ...B, updated: open - day },
    { ...B, updated: open },
    { ...B, volume: NaN },
    { ...B, volume: -1 },
  ])
    assert.throws(() => sum(b));
});
test("minute intersection uses timestamps, skips gaps and never counts duplicate values", () => {
  const a = [
      [1, 20],
      [2, 40],
      [3, 10],
    ],
    b = [
      [3, 100],
      [1, 0],
    ];
  assert.deepEqual(sumMatching([a, b]), [
    [1, 20],
    [3, 110],
  ]);
  assert.deepEqual(sumMatching([a, []]), []);
  assert.deepEqual(sumMatching([a, [[2, NaN]]]), []);
  assert.throws(() => sumMatching([a, a.concat(a)]));
});
const points = Array.from({ length: 375 }, (_, i) => [open + i * 60, 4]);
const pages = [
  { total: 5, roster: "abc", done: 4, through: open + 375 * 60, points },
  {
    total: 5,
    roster: "abc",
    done: 5,
    through: open + 375 * 60,
    points: points.map(([t]) => [t, 1]),
  },
];
test("each intraday interval agrees with the session, including the last short candle", () => {
  for (const step of [60, 180, 300, 900, 1800, 3600]) {
    const series = minuteVolumes(pages, today, step).points;
    assert.equal(series.get(open), (5 * step) / 60);
    assert.equal(
      [...series.values()].reduce((a, b) => a + b),
      1875,
    );
  }
  assert.equal(minuteVolumes(pages, today, 3600).points.get(open + 21600), 75);
});
test("partial pages, changed membership, missing minutes and in-progress bars cannot produce totals", () => {
  const withLast = (changes) =>
    minuteVolumes([pages[0], { ...pages[1], ...changes }], today, 300).points;
  assert.throws(() => minuteVolumes([pages[0]], today, 300));
  assert.throws(() => withLast({ roster: "changed" }));
  assert.throws(() => withLast({ through: open - day }));
  assert.equal(withLast({ points: points.slice(1) }).has(open), false);
  assert.deepEqual([...withLast({ through: open + 360 })], [[open, 25]]);
});
test("NSE history matches the correct day and index, never rupee turnover", () => {
  const data =
    "Index Name,Index Date,Volume,Turnover (Rs. Cr.)\nNifty 50,21-12-2026,23500,55\nNifty Bank,21-12-2026,900,66";
  assert.deepEqual(closingVolumes(data, today - day), {
    NIFTY: 23500,
    BANKNIFTY: 900,
  });
  assert.throws(() => closingVolumes(data, today));
  const row = {
    HIT_INDEX_NAME: "NIFTY 50",
    HIT_TIMESTAMP: "21-DEC-2026",
    HIT_TRADED_QTY: "23500",
    HIT_TURNOVER: 55,
  };
  assert.deepEqual(archiveVolumes([row], "NIFTY", today - day, today), [
    [today - day, 23500],
  ]);
  assert.deepEqual(archiveVolumes([row], "BANKNIFTY", today - day, today), []);
  assert.deepEqual(
    archiveVolumes(
      [{ ...row, HIT_TRADED_QTY: null }],
      "NIFTY",
      today - day,
      today,
    ),
    [],
  );
  assert.deepEqual(
    archiveVolumes(
      [row, { ...row, HIT_TIMESTAMP: "01-JAN-2027" }],
      "NIFTY",
      today - day,
      today,
    ),
    [[today - day, 23500]],
  );
  assert.throws(() => archiveVolumes([row, row], "NIFTY", today - day, today));
  assert.throws(() => closingVolumes("Index Name,Index Date\nNifty 50,21-12-2026", today-day));
  assert.throws(() => closingVolumes(data + "\nNifty 50,21-12-2026,7,1", today-day));
});
test("period totals use each session once and do not fill missing days or weeks with today's basket", () => {
  const sessions = [today - day, today - 4 * day],
    totals = new Map([
      [today - day, 12],
      [today - 4 * day, 50],
    ]);
  for (const interval of ["1W", "1M", "1Y"]) {
    const bucket = (t) => periodStart(t, interval),
      period = bucket(today);
    const history = dailyVolumes(sessions, totals, bucket);
    assert.equal(
      mergeSession(history, today, period, 0, 7).get(period),
      interval === "1W" ? 19 : 69,
    );
    assert.ok(
      Number.isNaN(
        mergeSession(
          dailyVolumes(sessions, new Map(), bucket),
          today,
          period,
          0,
          7,
        ).get(period),
      ),
    );
    assert.ok(
      Number.isNaN(
        mergeSession(new Map(), today, period, undefined, 7).get(period),
      ),
    );
  }
  assert.equal(
    mergeSession(new Map(), today, today, undefined, 7).get(today),
    7,
  );
  assert.throws(() => dailyVolumes([today - day, today - day], totals, (t) => periodStart(t, "1W")));
});
test("Volume MA resets after a gap and VWAP never prices a partial session", () => {
  const bars = [15, 5, NaN, 25, 5].map((volume, i) => ({
    time: open + i * 60,
    open: 5,
    high: i + 1,
    low: i + 1,
    close: i + 1,
    volume,
  }));
  const ctx = {
    interval: "1m",
    open: 33300,
    minutes: [],
    daily: [],
    now: today + 40000,
  };
  const volume = displayTraces(
    calculate({ ...study("Volume", "vol"), length: 2 }, bars, ctx),
    bars,
  );
  assert.deepEqual(volume.traces[0].values, [15, 5, NaN, 25, 5]);
  assert.deepEqual(volume.traces[1].values, [NaN, 10, NaN, NaN, 15]);
  assert.deepEqual(calculate(study("VWAP", "v"), bars, ctx).traces[0].values, [
    1,
    1.25,
    NaN,
    NaN,
    NaN,
  ]);
});
