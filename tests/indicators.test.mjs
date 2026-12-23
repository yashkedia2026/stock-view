import test from "node:test";
import assert from "node:assert/strict";
import {
  study,
  calculate,
  displayTraces,
  resolvedStudy,
  kinds,
  levels,
  pivotPeriod,
  presets,
} from "../lib/indicators.ts";
import { contractDisplay, preferences } from "../lib/display.ts";

const day = 86400,
  start = Date.UTC(2026, 11, 21) / 1000;
const ctx = {
  now: start + 40000,
  interval: "5m",
  open: 33300,
  minutes: [],
  daily: [],
};
const bar = (close, i = 0) => ({
  time: start + 33300 + i * 60,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 10 * (i + 1),
});
const rising = Array.from({ length: 100 }, (_, i) => bar(i + 1, i));
const run = (kind, bars = rising, options = {}, context = ctx) =>
  calculate({ ...study(kind, "test"), ...options }, bars, context);
const last = (result) => result.traces.map((t) => t.values.at(-1));
const near = (n, x) => assert.ok(Math.abs(n - x) < 1e-7, n + " vs " + x);

test("all Phase 1 studies and six templates have stable instance IDs", () => {
  assert.equal(kinds.length, 31);
  assert.equal(presets.length, 6);
  for (const p of presets)
    assert.equal(new Set(p.studies.map((s) => s.id)).size, p.studies.length);
  for (const kind of kinds) assert.ok(run(kind, []).message);
});
test("Phase 2 momentum and average studies produce bounded values and warm up", () => {
  const bars = Array.from({ length: 40 }, (_, i) => bar(100 + i));
  const stochastic = run("Stochastic", bars, { length: 14 });
  assert.equal(stochastic.traces.length, 2);
  assert.equal(stochastic.traces[0].values[12], Number.NaN);
  assert.ok(stochastic.traces[0].values.at(-1) <= 100);
  assert.ok(
    run("WilliamsR", bars, { length: 14 }).traces[0].values.at(-1) <= 0,
  );
  assert.equal(
    run("ROC", bars, { length: 10 }).traces[0].values[9],
    Number.NaN,
  );
  assert.ok(
    Number.isFinite(run("CCI", bars, { length: 14 }).traces[0].values.at(-1)),
  );
  assert.ok(
    Number.isFinite(run("WMA", bars, { length: 5 }).traces[0].values.at(-1)),
  );
  assert.ok(
    Number.isFinite(run("HMA", bars, { length: 5 }).traces[0].values.at(-1)),
  );
  assert.equal(
    run("Donchian", bars, { length: 5 }).traces[0].values.at(-1),
    bars.at(-1).high,
  );
});
test("new study settings survive storage round trips and preserve reference outputs", () => {
  const values = [10, 11, 12, 13, 14, 15].map((x, i) => ({
    time: start + 33300 + i * 60,
    open: x,
    high: x + 2,
    low: x - 2,
    close: x,
    volume: 100 + i,
  }));
  const specs = [
    { kind: "WMA", length: 3, expected: 14.333333333333334 },
    { kind: "ROC", length: 2, expected: 100 * (15 / 13 - 1) },
    { kind: "OBV", expected: 515 },
    {
      kind: "AnchoredVWAP",
      start: values[2].time,
      expected: 13.51207729468599,
    },
  ];
  for (const spec of specs) {
    const configured = {
      ...study(spec.kind, "persisted"),
      ...spec,
      source: "close",
      hidden: true,
      excluded: ["1m"],
    };
    const restored = JSON.parse(JSON.stringify(configured));
    assert.deepEqual(restored, configured);
    near(
      run(restored.kind, values, restored).traces[0].values.at(-1),
      spec.expected,
    );
  }
});
test("rolling averages and bands require history and use population deviation", () => {
  const bars = [2, 3, 4, 5].map(bar);
  assert.deepEqual(run("SMA", bars, { length: 3 }).traces[0].values, [
    NaN,
    NaN,
    3,
    4,
  ]);
  assert.deepEqual(run("EMA", bars, { length: 3 }).traces[0].values, [
    NaN,
    NaN,
    3.25,
    4.125,
  ]);
  assert.ok(run("EMA", rising, { length: 200 }).message);
  assert.deepEqual(last(run("Volume", bars, { length: 2 })), [35]);
  const [basis, upper, lower] = last(run("BB", bars, { length: 3 }));
  near(basis, 4);
  near(upper, 4 + 2 * Math.sqrt(2 / 3));
  near(lower, 4 - 2 * Math.sqrt(2 / 3));
});
test("RSI, ATR and ADX use Wilder smoothing including gaps and flat prices", () => {
  assert.deepEqual(last(run("RSI")), [100]);
  assert.deepEqual(
    last(run("RSI", [10, 10, 10].map(bar), { length: 2 })),
    [50],
  );
  near(
    last(run("RSI", [10, 11, 10, 12].map(bar), { length: 2 }))[0],
    (100 * 1.25) / 1.5,
  );
  assert.equal(last(run("ATR", [10, 16, 17].map(bar), { length: 2 }))[0], 3.25);
  assert.equal(last(run("ADX"))[0], 100);
  assert.equal(run("ADX").traces[0].values.findIndex(Number.isFinite), 27);
});
test("MACD histogram is the spread minus its signal, supertrend breaks at a reversal", () => {
  const [hist, macd, signal] = last(run("MACD"));
  near(hist, macd - signal);
  near(macd, 7 + 5.5 * (11 / 13) ** 99 - 12.5 * (25 / 27) ** 99);
  const line = run("Supertrend").traces[0];
  near(line.values[9], 16);
  near(line.values.at(-1), 94);
  assert.deepEqual(line.breaks, [15]);
  assert.notEqual(line.colors.at(-1), line.colors[9]);
});
test("VWAP resets on the next session and flags missing volume", () => {
  const bars = [
    bar(100),
    bar(103, 1),
    { ...bar(150, 2), time: start + day + 33300 },
  ];
  assert.deepEqual(run("VWAP", bars).traces[0].values, [100, 102, 150]);
  for (const k of ["Volume", "VWAP"])
    assert.equal(
      run(k, [{ ...bar(1), volume: 0 }]).message,
      "Volume unavailable",
    );
  assert.ok(run("VWAP", bars, {}, { ...ctx, interval: "1D" }).message);
});
test("volume averages retain fractional lots", () => {
  const display = contractDisplay(
    { segment: "NSEFO", kind: "FUT", lotSize: 100 },
    preferences({ unit: "Lots" }),
  );
  assert.equal(display.average(250), "2.5");
  assert.equal(display.format(250), "—");
});
test("traditional NIFTY pivot levels match the screenshot for the implied prior HLC", () => {
  const s = { ...study("Pivots", "p"), levels: 5 };
  assert.deepEqual(
    levels(s, { high: 25819.6, low: 25543.3, close: 25728.55 }).map(
      ([, n]) => +n.toFixed(2),
    ),
    [
      25697.15, 25851, 25574.7, 25973.45, 25420.85, 26127.3, 25298.4, 26281.15,
      25175.95, 26435, 25053.5,
    ],
  );
  assert.deepEqual(
    ["1m", "15m", "30m", "1h", "1D", "1W"].map((i) => pivotPeriod(s, i)),
    ["Daily", "Daily", "Weekly", "Weekly", "Monthly", "Yearly"],
  );
});
test("previous levels ignore the current day, use the last trading day and order CPR correctly", () => {
  const friday = { ...bar(99), time: start - 3 * day, high: 104, low: 96 };
  const context = { ...ctx, daily: [friday, bar(300)] };
  assert.deepEqual(last(run("Previous", rising, {}, context)), [104, 96, 99]);
  const [tc, p, bc] = last(run("CPR", rising, {}, context));
  near(p, 299 / 3);
  near(tc, 100);
  near(bc, 2 * p - 100);
  assert.equal(
    last(run("Pivots", rising, { timeframe: "Weekly" }, context))[0],
    p,
  );
  assert.ok(run("CPR", rising, {}, { ...ctx, daily: [bar(300)] }).message);
});
test("opening range requires every completed minute and starts after the window", () => {
  const context = { ...ctx, minutes: rising };
  const result = run("ORB", rising, {}, context);
  assert.equal(result.traces[0].values.findIndex(Number.isFinite), 15);
  assert.deepEqual(last(result), [16, 0]);
  assert.ok(run("ORB", rising, {}, { ...context, now: start + 33400 }).message);
  assert.ok(
    run("ORB", rising, {}, { ...context, minutes: rising.slice(1) }).message,
  );
});
test("Fibonacci uses swing order, manual prices and reversal", () => {
  const auto = last(run("Fib"));
  near(auto[0], 101);
  near(auto[3], 50.5);
  near(auto[6], 0);
  const manual = last(
    run("Fib", rising, { start: 200, end: 100, reverse: true }),
  );
  near(manual[0], 200);
  near(manual[4], 138.2);
  near(manual[6], 100);
});
test("daily previous levels use steps so one-candle levels remain visible", () => {
  const daily = [
    bar(1),
    { ...bar(2), time: start + day },
    { ...bar(3), time: start + 2 * day },
  ];
  const result = run("Previous", daily, {}, { ...ctx, interval: "1D", daily });
  const close = result.traces[2];
  assert.deepEqual(close.values, [NaN, 1, 2]);
  assert.equal(close.steps, true);
  assert.deepEqual(close.breaks, []);
});
test("manual Fibonacci prices only apply to the selected instrument", () => {
  const options = { start: 100, end: 120, instrument: "NSECM-1" };
  assert.equal(
    run("Fib", rising, options, { ...ctx, instrument: "NSECM-2" }).traces
      .length,
    0,
  );
  assert.equal(
    run("Fib", rising, options, { ...ctx, instrument: "NSECM-1" }).traces
      .length,
    7,
  );
});

test("volume display distinguishes unavailable data, zero bars and moving averages", () => {
  const s = study("Volume", "vol", 2);
  const bars = [{ ...bar(1), volume: 0 }, bar(2, 1)];
  const r = displayTraces(calculate(s, bars, ctx), bars);
  assert.equal(r.pane, true);
  assert.deepEqual(
    r.traces.map((t) => t.values),
    [
      [0, 20],
      [NaN, 10],
    ],
  );
  const empty = displayTraces(
    calculate(s, bars.slice(0, 1), ctx),
    bars.slice(0, 1),
  );
  assert.equal(empty.traces.length, 0);
  assert.equal(empty.message, "Volume unavailable");
  const overlay = displayTraces(
    run("Volume", bars, { overlay: true, disabled: ["Vol MA"] }),
    bars,
  );
  assert.equal(overlay.pane, false);
  assert.equal(overlay.traces.length, 1);
});
test("RSI smoothing respects warmup, source and guides", () => {
  const result = run("RSI", rising, {
    smoothing: "SMA",
    smoothLength: 3,
    upper: 80,
    lower: 20,
  });
  assert.deepEqual(result.traces[0].guides, [20, 50, 80]);
  assert.equal(result.traces[1].values.findIndex(Number.isFinite), 16);
  assert.deepEqual(last(result), [100, 100]);
  assert.deepEqual(
    last(run("SMA", rising, { length: 2, source: "high" })),
    [100.5],
  );
});
test("higher timeframes use completed periods only", () => {
  const daily = [0, 1, 2].map((i) => ({
    ...bar(i + 1),
    time: start + i * day,
  }));
  const result = resolvedStudy(
    { ...study("SMA", "one", 1), resolution: "Daily" },
    daily.map((b) => ({ ...b, time: b.time + 33300 })),
    { ...ctx, daily },
  );
  assert.deepEqual(result.traces[0].values, [NaN, 1, 2]);
});
test("pivot methods respect their level count and range", () => {
  const sample = { high: 110, low: 90, close: 100 };
  const pivots = (pivotType) =>
    levels({ ...study("Pivots", "p"), levels: 5, pivotType }, sample);
  assert.equal(pivots("Classic").length, 9);
  near(pivots("Classic")[7][1], 160);
  assert.equal(pivots("Fibonacci").length, 7);
  near(pivots("Fibonacci")[1][1], 107.64);
  near(pivots("Camarilla")[8][1], 89);
  near(pivots("Camarilla")[9][1], (110 / 90) * 100);
});
