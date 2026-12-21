import assert from "node:assert/strict";
import test from "node:test";
import { hasOpenInterest, parseOpenInterest } from "../lib/open-interest.ts";

test("only stock, index and commodity derivatives show OI", () => {
  for (const segment of ["NSEFO", "MCXFO"]) {
    for (const kind of ["FUT", "CE", "PE"])
      assert.ok(hasOpenInterest({ segment, kind }));
  }
  for (const kind of ["EQ", "INDEX"])
    assert.equal(hasOpenInterest({ segment: "NSECM", kind }), false);
});

const row = {
  ExchangeSegment: 2,
  ExchangeInstrumentID: 58875,
  ExchangeTimeStamp: 1482318755,
  OpenInterest: 12083695,
  UnderlyingTotalOpenInterest: 814115350,
};

test("same ID across exchanges keeps separate contract OI and normalizes timestamps", () => {
  const commodity = {
    ...row,
    ExchangeSegment: 51,
    ExchangeTimeStamp: 1797851565,
    OpenInterest: "7330",
  };
  assert.deepEqual(
    parseOpenInterest(
      [commodity, JSON.stringify(row), { ...row, ExchangeInstrumentID: 1 }],
      ["NSEFO-58875", "MCXFO-58875"],
    ),
    {
      "NSEFO-58875": { value: 12083695, updated: 1797851555 },
      "MCXFO-58875": { value: 7330, updated: 1797851565 },
    },
  );
});

test("missing OI stays unavailable, a zero is valid, older duplicates are ignored", () => {
  const keys = ["NSEFO-58875"];
  const bad = [null, undefined, "", " ", false, -1, 2.3, "NaN"].map(
    (OpenInterest) => ({ ...row, OpenInterest }),
  );
  assert.deepEqual(parseOpenInterest(bad, keys), {});
  assert.deepEqual(
    parseOpenInterest(
      ["invalid json", null, { ...row, OpenInterest: 0 }, { ...row, ExchangeTimeStamp: 1482318700 }],
      keys,
    ),
    { "NSEFO-58875": { value: 0, updated: 1797851555 } },
  );
});
