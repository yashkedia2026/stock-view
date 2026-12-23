import test from "node:test";
import assert from "node:assert/strict";
import {
  monitorConfig,
  webhookUrl,
  detectPremiumAlerts,
} from "../lib/premium-monitor.ts";

const pair = {
  id: "nifty-a",
  symbol: "NIFTY",
  expiry: "2026-12-31",
  strike: 25000,
  callKey: "NSEFO-1",
  putKey: "NSEFO-2",
  points: 5,
  percent: 2,
};
test("monitor is explicitly configured with a bounded fixed-key list", () => {
  assert.deepEqual(monitorConfig(JSON.stringify([pair])), [pair]);
  for (const raw of [
    undefined,
    "nope",
    "{}",
    JSON.stringify(Array(11).fill(pair)),
    JSON.stringify([{ ...pair, callKey: "https://bad" }]),
    JSON.stringify([{ ...pair, points: 0 }]),
    JSON.stringify([{ ...pair, expiry: "2026-02-30" }]),
  ])
    if (raw !== undefined) assert.throws(() => monitorConfig(raw));
  assert.deepEqual(monitorConfig(undefined), []);
});
test("webhook must be HTTPS and contain no embedded credentials", () => {
  assert.equal(
    webhookUrl("https://hooks.example.test/abc").hostname,
    "hooks.example.test",
  );
  assert.throws(() => webhookUrl("http://localhost/hook"));
  assert.throws(() => webhookUrl("https://user:pass@example.test/hook"));
});
test("alerts use paired current minute closes and reject gaps or stale changes", () => {
  const result = detectPremiumAlerts([pair], {
    "NSEFO-1": [
      [100, 10, null],
      [160, 14, null],
    ],
    "NSEFO-2": [
      [100, 20, null],
      [160, 22, null],
    ],
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].premium, 36);
  assert.equal(result[0].change, 6);
  assert.equal(result[0].dedupeKey, "nifty-a:160:up");
  assert.deepEqual(
    detectPremiumAlerts([pair], {
      "NSEFO-1": [
        [100, 10, null],
        [280, 20, null],
      ],
      "NSEFO-2": [
        [100, 20, null],
        [280, 20, null],
      ],
    }),
    [],
  );
  assert.deepEqual(
    detectPremiumAlerts([pair], {
      "NSEFO-1": [
        [100, 10, null],
        [160, 20, null],
      ],
      "NSEFO-2": [[100, 20, null]],
    }),
    [],
  );
});
test("monitor excludes unfinished bars and stale alerts", () => {
  const data = {
    "NSEFO-1": [[60, 10, null], [120, 20, null]],
    "NSEFO-2": [[60, 10, null], [120, 20, null]],
  };
  assert.equal(detectPremiumAlerts([pair], data, 150).length, 0);
  assert.equal(detectPremiumAlerts([pair], data, 181).length, 1);
  assert.equal(detectPremiumAlerts([pair], data, 300).length, 0);
});
