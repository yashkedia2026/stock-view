import assert from "node:assert/strict";
import test from "node:test";
import {
  excelAuthorized,
  excelDirectory,
  excelPage,
  excelRows,
} from "../lib/excel.ts";

const item = (i) => ({
  key: "NSECM-" + i,
  kind: "EQ",
  symbol: "STOCK" + i,
  isin: "INE" + String(i).padStart(9, "0"),
  segment: "NSECM",
});
const auth = (pass) =>
  "Basic " + Buffer.from("stockview:" + pass).toString("base64");

test("Excel authentication fails closed", () => {
  const pw = "a".repeat(32);
  assert.equal(excelAuthorized(null, pw), false);
  assert.equal(excelAuthorized(auth(""), ""), false);
  assert.equal(excelAuthorized(auth("x".repeat(32)), pw), false);
  assert.equal(excelAuthorized(auth(pw), pw), true);
});

test("only unambiguous, enabled NSE equities with valid identifiers are returned", () => {
  const input = [
    item(1),
    item(2),
    { ...item(3), isin: item(2).isin },
    item(4),
    { ...item(4), isin: item(5).isin },
    { ...item(6), isin: "" },
    { ...item(7), kind: "INDEX" },
    { ...item(8), segment: "NSEFO" },
    item(9),
  ];
  assert.deepEqual(
    excelDirectory(input, "ALL_EQ").unique.map((i) => i.key),
    ["NSECM-1", "NSECM-9"],
  );
  assert.deepEqual(
    excelDirectory(input, "STOCK9").unique.map((i) => i.key),
    ["NSECM-9"],
  );
  assert.throws(() => excelDirectory(input, ""));
});

test("a 1,302-security export uses 27 ordered pages with one broker batch each", async () => {
  const list = Array.from({ length: 1302 }, (_, i) => item(i + 1));
  const dir = excelDirectory(list, "ALL_EQ");
  let cursor = "",
    pages = 0,
    calls = 0;
  const seen = [];
  do {
    const page = excelPage(dir, cursor);
    pages++;
    assert.ok(page.securities.length <= 50);
    const rows = await excelRows(page.securities, async (keys) => {
      assert.equal(keys.length, pages === 27 ? 2 : 50);
      calls++;
      return Object.fromEntries(
        keys
          .reverse()
          .map((key) => [
            key,
            {
              price: Number(key.split("-")[1]),
              change: 1.25,
              updated: 1797595200,
            },
          ]),
      );
    });
    for (const row of rows) {
      assert.equal(row.isin, item(row.price).isin);
      assert.equal(row.asOf, "2026-12-18T12:00:00");
      assert.equal(row.changePercent, 0.0125);
      seen.push(row.isin);
    }
    cursor = page.next;
  } while (cursor);
  assert.deepEqual(
    seen,
    list.map((x) => x.isin),
  );
  assert.deepEqual([pages, calls], [27, 27]);
  const first = excelPage(dir, "");
  assert.equal(
    excelPage(excelDirectory(list.slice(1), "ALL_EQ"), first.next),
    null,
  );
  for (const s of ["NaN", "1", "50.1", "-50", "1350"])
    assert.equal(excelPage(dir, dir.version + "." + s), null);
});

test("an oversized Excel page is rejected before contacting the broker", async () => {
  await assert.rejects(
    excelRows(Array.from({ length: 51 }, (_, i) => item(i + 1)), async () => {
      assert.fail("unexpected broker request");
    }),
    /Invalid Excel page/,
  );
});

test("bad quotes cannot become prices and upstream errors stop the refresh", async () => {
  const rows = await excelRows([1, 2, 3, 4].map(item), async () => ({
    "NSECM-1": { price: 0, updated: 1797595200 },
    "NSECM-2": { price: NaN, updated: 1797595200 },
    "NSECM-3": { price: 100, updated: 0 },
  }));
  assert.deepEqual(rows, []);
  await assert.rejects(
    excelRows([item(1)], async () => {
      throw Error("outage");
    }),
  );
});

test("positive, negative, zero, and unavailable changes remain numeric or blank", async () => {
  const rows = await excelRows([item(1), item(2), item(3), item(4)], async () => ({
    "NSECM-1": { price: 100, change: 0, updated: 1797595200 },
    "NSECM-2": { price: 101, change: NaN, updated: 1797595200 },
    "NSECM-3": { price: 99, change: -0.5, updated: 1797595200 },
    "NSECM-4": { price: 102, change: 1.25, updated: 1797595200 },
  }));
  assert.deepEqual(
    rows.map((row) => row.changePercent),
    [0, null, -0.005, 0.0125],
  );
});
