import test from "node:test";
import assert from "node:assert/strict";
import {
  atMinimum,
  pairedStrikes,
  strikeExtremes,
  strikeKeys,
  strikeRows,
  strikeWindow,
} from "../lib/strike-table.ts";

const now = Date.parse("2026-12-23T09:48:36Z") / 1000;
const prices = {
  C1: { price: 328.15, updated: now - 1 },
  P1: { price: 265.85, updated: now - 1 },
  C2: { price: 277.1, updated: now - 2 },
  P2: { price: 313.7, updated: now - 3 },
  C3: { price: 232.4, updated: now - 2 },
  P3: { price: 365.9, updated: now - 2 },
};
const strikes = [
  { strike: 82_500, CE: "C1", PE: "P1" },
  { strike: 82_600, CE: "C2", PE: "P2" },
  { strike: 82_700, CE: "C3", PE: "P3" },
];

test("strike windows use the eligible ladder and exclude active option legs", () => {
  const ladder = Array.from({ length: 15 }, (_, i) => ({
    strike: 1_000 + i * 25,
    CE: "C" + i,
    PE: i === 8 ? undefined : "P" + i,
  }));
  const eligible = pairedStrikes(ladder.reverse());
  const visible = strikeWindow(eligible, 1_175);
  assert.equal(visible.length, 11);
  assert.equal(visible[0].strike, 1_050);
  assert.equal(visible.at(-1).strike, 1_325);
  assert.equal(strikeWindow(eligible, 1_200).length, 0);
  assert.equal(strikeWindow(eligible, eligible[0].strike).length, 6);
  const ids = strikeKeys(visible, ["C7", "P7"]).split(",");
  assert.equal(ids.length, 20);
  assert.ok(!ids.includes("C7") && !ids.includes("P7"));
});

test("sum matching call and put quotes and find the minimum in range", () => {
  const rows = strikeRows(strikes, prices, {}, now);
  const { min } = strikeExtremes(rows, (value) => value);
  assert.equal(min?.toFixed(2), "590.80");
  assert.equal(rows[1].premium?.toFixed(2), "590.80");
  assert.deepEqual(
    rows.filter((row) => atMinimum(row.premium, min)).map((row) => row.strike),
    [82_600],
  );
  assert.ok(atMinimum(0.1 + 0.2, 0.3));
  assert.ok(!atMinimum(undefined, undefined));
});

test("stale, zero and incompatible leg values cannot produce a premium", () => {
  const rows = strikeRows(
    strikes,
    {
      ...prices,
      P1: { price: 0, updated: now },
      P2: { price: 20, updated: now - 40 },
      P3: { price: 100, updated: now - 15 },
    },
    {},
    now,
  );
  assert.equal(rows[0].put.price, undefined);
  assert.equal(rows[1].put.delayed, true);
  assert.equal(rows[2].mismatch, true);
  assert.equal(rows[2].put.price, 100);
  assert.ok(rows.every((row) => row.premium == null));
  assert.equal(strikeExtremes(rows, (value) => value).min, undefined);
});

test("OI uses an independent freshness policy and extrema use displayable counts", () => {
  const rows = strikeRows(
    strikes,
    prices,
    {
      C1: { value: 4_800, updated: now - 40 },
      P1: { value: 12_001, updated: now },
      C2: { value: 99_000, updated: now - 80 },
      P2: { value: 0, updated: now - 10 },
      P3: { value: 10_200, updated: now - 60 },
    },
    now,
  );
  assert.equal(rows[0].call.oiTime, now - 40);
  assert.equal(rows[1].call.interest, undefined);
  assert.equal(rows[1].put.interest, 0);
  const extremes = strikeExtremes(rows, (value) =>
    value != null && value % 60 === 0 ? value / 60 : undefined,
  );
  assert.equal(extremes.maxCall, 80);
  assert.equal(extremes.maxPut, 170);
});
