import test from "node:test";
import assert from "node:assert/strict";
import { crossedLevel, relativeStrength, relativeVolume, volumeProfile } from "../lib/chart-tools.ts";

const candle = (time, low, high, volume, close = high) => ({
  time, low, high, volume, close, open: low,
});

test("profile preserves reported volume and builds a contiguous 70% value area", () => {
  const candles = [
    candle(1, 10, 14, 40),
    candle(2, 11, 12, 30),
    candle(3, 12, 13, 20),
    candle(4, 12, 17, NaN),
    candle(5, 0, 100, 500),
  ];
  const profile = volumeProfile(candles, 4, 1, 4);
  assert.deepEqual(profile.bins.map(({ volume }) => volume), [10, 40, 30, 10]);
  assert.equal(profile.total, 90);
  assert.equal(profile.missing, 1);
  assert.equal(profile.poc, 11.5);
  assert.equal(profile.valueLow, 11);
  assert.equal(profile.valueHigh, 13);
});

test("profile places a flat candle at its price and rejects empty volume", () => {
  assert.equal(volumeProfile([candle(1, 12, 12, 5)], 1, 1)?.poc, 12);
  assert.equal(volumeProfile([candle(1, 12, 12, 0)], 1, 1), undefined);
});

test("relative strength rebases the first paired close and leaves unmatched candles blank", () => {
  const price = [candle(1, 10, 20, 5), candle(2, 10, 25, 5), candle(3, 10, 30, 5)];
  const benchmark = [candle(1, 1, 2, 5), candle(3, 1, 2, 5)];
  assert.deepEqual(relativeStrength(price, benchmark), [
    { time: 1, value: 100 },
    { time: 2 },
    { time: 3, value: 150 },
  ]);
});

test("relative volume uses a complete window of prior bars", () => {
  const candles = [10, 20, 45, NaN, 20, 20, 60].map((volume, index) =>
    candle(index, 10, 11, volume),
  );
  assert.deepEqual(relativeVolume(candles, 2), [NaN, NaN, 3, NaN, NaN, NaN, 3]);
});

test("level alerts respect direction, equality, and unavailable values", () => {
  assert.equal(crossedLevel(4, 5, 5, "above"), true);
  assert.equal(crossedLevel(5, 6, 5, "above"), false);
  assert.equal(crossedLevel(6, 5, 5, "below"), true);
  assert.equal(crossedLevel(6, 5, 5, "above"), false);
  assert.equal(crossedLevel(4, 6, 5, "either"), true);
  assert.equal(crossedLevel(6, NaN, 5, "either"), false);
});
