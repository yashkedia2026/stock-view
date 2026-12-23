import test from "node:test";
import assert from "node:assert/strict";
import { liveMatch, freshQuote } from "../lib/premium.ts";
import { alertReading, recordSample } from "../lib/pair-alert.ts";

const now = 36000;
const chain = {
  date: "2026-12-29",
  spot: "S",
  strikes: [
    { strike: 25450, CE: "C", PE: "P" },
    { strike: 25500, CE: "D", PE: "Q" },
  ],
};
const pair = { expiry: chain.date, call: 25450, put: 25450, follow: false };
const q = (price, updated = now) => ({ price, updated });
const quotes = { S: q(25430), C: q(187.05), P: q(112.15), Q: q(135) };
const sample = liveMatch(chain, pair, quotes, now).sample;

test("active premium uses the selected strikes, original timestamps and no invented OI", () => {
  assert.equal(sample.premium, 299.2);
  assert.equal((sample.premium - 307.75).toFixed(2), "-8.55");
  assert.equal(
    ((100 * (sample.premium - 307.75)) / 307.75).toFixed(2),
    "-2.78",
  );
  assert.equal(sample.time, now);
  assert.equal(sample.oi, undefined);
  assert.equal(sample.synthetic, 25450 + 187.05 - 112.15);
  const strangle = liveMatch(
    chain,
    { ...pair, put: 25500 },
    quotes,
    now,
  ).sample;
  assert.equal(strangle.synthetic, undefined);
  assert.equal(strangle.premium, 322.05);
  assert.equal(
    liveMatch(chain, { ...pair, expiry: "other" }, quotes, now).sample,
    undefined,
  );
});

test("reject missing, zero, skewed, future, expired and out of order legs", () => {
  for (const P of [
    undefined,
    q(0),
    q(Infinity),
    q(112, now - 7),
    q(112, now + 3),
    q(112, now - 16),
  ]) {
    assert.match(liveMatch(chain, pair, { ...quotes, P }, now).issue, /PE/);
  }
  assert.equal(freshQuote(q(10, 86399), 86400), false);
  assert.equal(
    liveMatch(chain, pair, quotes, now, { ...sample, time: now + 1 }).issue,
    "Out of order",
  );
  assert.equal(
    liveMatch(chain, pair, { ...quotes, S: undefined }, now).sample.spot,
    undefined,
  );
});
test("a threshold only crosses on an observed transition and retries are ignored", () => {
  const rule = { mode: "Above", source: "Premium", threshold: 300 };
  const history = [sample];
  const next = { ...sample, premium: 301, time: now + 3 };
  assert.ok(recordSample(history, next));
  assert.equal(recordSample(history, next), false);
  assert.equal(alertReading(rule, history).previous, false);
  assert.equal(alertReading(rule, history).hit, true);
  recordSample(history, { ...next, time: now + 6 });
  assert.equal(alertReading(rule, history).previous, true);
  recordSample(history, { ...next, time: now + 21 });
  assert.equal(alertReading(rule, history), undefined);
});
test("custom spike windows keep the same pair and distinguish CE from PE", () => {
  const samples = [];
  for (let offset = 0; offset <= 120; offset += 3)
    recordSample(samples, {
      ...sample,
      time: now + offset,
      ce: { price: 100 + offset / 3 },
    });
  const rule = {
    mode: "Rise",
    source: "CE",
    minutes: 2,
    threshold: 39,
    percent: true,
  };
  assert.equal(alertReading(rule, samples).value, 40);
  assert.equal(alertReading({ ...rule, source: "PE" }, samples).hit, false);
  assert.equal(alertReading({ ...rule, minutes: 3 }, samples), undefined);
  recordSample(samples, { ...sample, call: 25500, time: now + 123 });
  assert.equal(samples.length, 1);
  assert.equal(alertReading(rule, samples), undefined);
});
