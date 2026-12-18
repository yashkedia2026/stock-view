import assert from "node:assert/strict";
import test from "node:test";
import { parseDerivative, restoreFutures } from "../lib/contracts.ts";

const today = "2026-12-18";
const expiry = "2026-12-29";
function row(
  id,
  type,
  name,
  series = "FUTSTK",
  symbol = "RELIANCE",
  segment = "NSEFO",
) {
  const fields = [segment, String(id), String(type), symbol, name, series];
  fields[16] = expiry + "T14:30:00";
  return fields;
}
const december = parseDerivative(
  row(59097, 1, "RELIANCE26DECFUT"),
  "NSEFO",
  today,
);
const spread = {
  key: "NSEFO-15183953",
  symbol: "RELIANCE",
  name: "RELIANCE26DEC27JANFUT",
  segment: "NSEFO",
  kind: "FUT",
  expiry,
};
const equity = {
  key: "NSECM-2885",
  kind: "EQ",
  segment: "NSECM",
  symbol: "RELIANCE",
  name: "Reliance Industries",
};
const workspace = {
  active: spread,
  list: [equity, { ...spread }, december],
  interval: "1D",
  range: "6M",
};

test("only the outright is returned even when the spread comes first", () => {
  const rows = [
    row(15183953, 4, spread.name),
    row(59097, 1, "RELIANCE26DECFUT"),
  ];
  const result = rows
    .map((f) => parseDerivative(f, "NSEFO", today))
    .filter(Boolean);
  assert.deepEqual(
    result.map((i) => i.key),
    ["NSEFO-59097"],
  );
  assert.equal(result[0].expiry, expiry);
  assert.equal(
    parseDerivative(
      row(15126749, 4, "NIFTY26DEC27JANFUT", "FUTIDX", "NIFTY"),
      "NSEFO",
      today,
    ),
    undefined,
  );
  assert.equal(parseDerivative(rows[1], "NSEFO", "2026-12-30"), undefined);
});

test("ordinary MCX futures and options retain their contract details", () => {
  const future = row(590881, 1, "GOLDFUT", "FUTCOM", "GOLD", "MCXFO");
  assert.equal(parseDerivative(future, "MCXFO", today).kind, "FUT");
  for (const [side, kind] of [
    ["3", "CE"],
    ["4", "PE"],
  ]) {
    const option = row(202, 2, "RELIANCE26DEC1300" + kind, "OPTSTK");
    option.push("1300", side);
    const parsed = parseDerivative(option, "NSEFO", today);
    assert.equal(parsed.kind, kind);
    assert.equal(parsed.strike, 1300);
  }
});

test("saved chart and watchlist repair once, preserving equity, expiry, ordering and range", async () => {
  const january = { ...december, key: "NSEFO-55121", expiry: "2027-01-25" };
  const fixed = await restoreFutures(
    workspace,
    today,
    async (segment, symbols) => {
      assert.equal(segment, "NSEFO");
      assert.deepEqual(symbols, ["RELIANCE"]);
      return [january, december];
    },
  );
  assert.deepEqual(fixed, {
    ...workspace,
    active: december,
    list: [equity, december],
  });
  assert.equal(await restoreFutures(fixed, today, assert.fail), fixed);
});

test("unmatched contracts stay unavailable and never roll to a different instrument", async () => {
  const state = { ...workspace, list: [equity] };
  for (const data of [
    [],
    [{ ...december, expiry: "2027-01-25" }],
    [{ ...december, segment: "MCXFO" }],
    [{ ...december, symbol: "OTHER" }],
    [december, { ...december, key: "NSEFO-9" }],
  ]) {
    const fixed = await restoreFutures(state, today, async () => data);
    assert.equal(fixed.active.unavailable, true);
    assert.deepEqual(fixed.list, [equity]);
  }
  assert.equal(await restoreFutures(state, "2026-12-30", assert.fail), state);
});
