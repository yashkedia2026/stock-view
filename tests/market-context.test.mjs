import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarFor,
  calendarCoverage,
  sessionDescription,
} from "../lib/market-context.ts";

test("NSE calendar stays within its verified 2026 coverage", () => {
  const calendar = calendarFor("NSEFO");
  assert.equal(calendar?.length, 15);
  assert.equal(
    calendar?.find((h) => h.date === "2026-12-25")?.name,
    "Christmas",
  );
  assert.equal(calendarCoverage("2026-12-31"), true);
  assert.equal(calendarCoverage("2027-01-01"), false);
});

test("MCX keeps separate morning and evening statuses from its published list", () => {
  const calendar = calendarFor("MCXFO");
  assert.equal(calendar?.length, 16);
  assert.deepEqual(
    calendar?.find((h) => h.date === "2026-03-03"),
    {
      date: "2026-03-03",
      name: "Holi",
      morning: "Closed",
      evening: "Open",
    },
  );
  assert.deepEqual(
    calendar?.find((h) => h.date === "2026-04-03"),
    {
      date: "2026-04-03",
      name: "Good Friday",
      morning: "Closed",
      evening: "Closed",
    },
  );
});

test("unsupported BSE and currency calendars are not inferred from NSE dates", () => {
  assert.equal(calendarFor("BSECM"), undefined);
  assert.equal(calendarFor("NSECO"), undefined);
  assert.match(sessionDescription("NSEFO"), /15:45/);
});
