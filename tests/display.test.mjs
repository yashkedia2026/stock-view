import assert from "node:assert/strict";
import test from "node:test";
import {
  preferences,
  countIn,
  formatCount,
  changePercent,
  delta,
  contractDisplay,
} from "../lib/display.ts";
import { optionDirectory, chainRows, totals } from "../lib/option-chain.ts";
import { parseDerivative } from "../lib/contracts.ts";

test("old and malformed workspaces use Indian quantity and absolute changes", () => {
  assert.deepEqual(preferences(), {
    unit: "Qty",
    format: "Indian",
    percentChange: false,
  });
  assert.deepEqual(
    preferences({ format: "bad", unit: "kg", percentChange: "false" }),
    preferences(),
  );
  const display = {
    format: "International",
    unit: "Lots",
    percentChange: true,
  };
  assert.deepEqual(preferences(JSON.parse(JSON.stringify(display))), display);
});
test("NIFTY example uses one conversion and never rounds missing or fractional lots", () => {
  assert.equal(countIn(25900680, "Lots", 65), 398472);
  assert.equal(countIn(22385220, "Lots", 65), 344388);
  assert.equal(countIn(-86710, "Lots", 65), -1334);
  assert.equal(countIn(0, "Lots", 65), 0);
  assert.equal(countIn(123, "Lots", 65), undefined);
  for (const size of [undefined, 0, NaN, -1, 0.5, Infinity])
    assert.equal(countIn(65, "Lots", size), undefined);
  assert.equal(countIn(undefined, "Lots", 65), undefined);
});
test("compact formats share exact source values", () => {
  assert.equal(formatCount(25900680, "Indian"), "2.59 Cr");
  assert.equal(formatCount(25900680, "Absolute"), "2,59,00,680");
  assert.equal(formatCount(25900680, "International"), "25.9 M");
  assert.equal(formatCount(25900680, "International", true), "25,900,680");
  assert.equal(formatCount(398472, "Indian"), "3.98 L");
  assert.equal(formatCount(1e9, "International"), "1 B");
  assert.equal(delta(-86710, "Indian"), "-86.71 K");
  assert.equal(delta(5, "Indian", true), "+5.00%");
  assert.equal(formatCount(undefined, "Absolute"), "—");
});
test("MCX remains in lots, equities and missing NSE lot sizes remain in quantity", () => {
  const mcx = contractDisplay(
    { segment: "MCXFO", lotSize: 100 },
    preferences(),
  );
  assert.equal(mcx.unit, "Lots");
  assert.equal(mcx.format(817), "817");
  assert.equal(countIn(817, "Qty", 100, true), undefined);
  for (const segment of ["NSECM", "NSEFO"])
    assert.equal(
      contractDisplay({ segment }, preferences({ unit: "Lots" })).unit,
      "Qty",
    );
});
test("each expiry has its own verified lot size, including inconsistent master records", () => {
  const parts = ["NSEFO", "58621", "2", "NIFTY", "NIFTY25600PE", "OPTIDX"];
  parts[12] = "65";
  parts[16] = "2026-12-22T14:30:00";
  parts[17] = "25600";
  parts[18] = "4";
  const option = parseDerivative(parts, "NSEFO", "2026-12-21");
  assert.equal(option.lotSize, 65);
  assert.equal(option.indexDerivative, true);
  const next = { ...option, key: "B", expiry: "2027-01-01", lotSize: 30 };
  assert.deepEqual(
    optionDirectory([option, next], "NIFTY").map((e) => e.lotSize),
    [65, 30],
  );
  assert.equal(
    optionDirectory(
      [option, { ...option, key: "C", kind: "CE", lotSize: 30 }],
      "NIFTY",
    )[0].lotSize,
    undefined,
  );
});
test("historical percent uses starting OI and excludes missing or zero baselines", () => {
  const rows = chainRows(
    [{ strike: 100, CE: "C", PE: "P" }],
    { interest: {}, quotes: {} },
    {
      C: [
        [60, 5, 650],
        [120, 7, 780],
      ],
      P: [
        [60, 8, 0],
        [120, 9, 390],
      ],
    },
    60,
    120,
  );
  assert.equal(changePercent(rows[0].call), 20);
  assert.equal(changePercent(rows[0].put), undefined);
  assert.equal(changePercent({ oi: 0, change: -65 }), -100);
  assert.equal(changePercent({ oi: 65 }), undefined);
  assert.equal(totals(rows).ratio, 0.5);
});
