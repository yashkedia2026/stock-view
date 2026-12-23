import assert from "node:assert/strict";
import test from "node:test";
import {
  alignDecay,
  comparableSessions,
  daysToExpiry,
  decaySession,
  earlierExpiries,
  previousSession,
  rememberSession,
  sessionAtDTE,
} from "../lib/decay-history.ts";

const pair = {
  instrument: "NSECM-26000",
  call: 25000,
  put: 25000,
  expiry: "2026-12-29",
  date: "2026-12-23",
};

test("uses the last observed trading session rather than a calendar offset", () => {
  const time = (date) => Date.parse(date) / 1000;
  const dates = ["2026-12-24", "2026-12-28", "2026-12-23"];
  assert.equal(
    previousSession(
      dates.map((date) => ({ time: time(date) })),
      "2026-12-28",
    ),
    "2026-12-24",
  );
  assert.equal(previousSession([], pair.date), undefined);
  assert.equal(
    sessionAtDTE("2026-12-22", daysToExpiry(pair.date, pair.expiry)),
    "2026-12-16",
  );
});

test("archives only observations of the selected fixed pair on the selected date", () => {
  const start = Date.parse(pair.date) / 1000;
  const row = {
    time: start + 9 * 3600 + 15 * 60,
    premium: 299,
    call: pair.call,
    put: pair.put,
  };
  const session = decaySession(pair, [
    row,
    { ...row, time: row.time + 60, call: 24950 },
    { ...row, time: row.time + 120, premium: NaN },
    { ...row, time: row.time + 180, premium: 297 },
    { ...row, time: row.time + 86400 },
  ]);
  assert.deepEqual(session.minutes, [
    [555, 299],
    [558, 297],
  ]);
  const archive = rememberSession([], session);
  assert.deepEqual(
    rememberSession(archive, { ...session, minutes: [[558, 296]] })[0].minutes,
    [
      [555, 299],
      [558, 296],
    ],
  );
  assert.equal(rememberSession(archive, { ...session, minutes: [] }), archive);
});

test("finds known past expiries without falling back to other strikes or exchanges", () => {
  const observed = {
    ...pair,
    date: "2026-12-16",
    expiry: "2026-12-22",
    minutes: [[555, 295]],
  };
  const archive = [
    observed,
    { ...observed, call: 25100 },
    { ...observed, instrument: "BSECM-26000" },
    { ...observed, date: "2026-12-28" },
  ];
  assert.deepEqual(comparableSessions({ ...pair, minutes: [] }, archive), [
    observed,
  ]);
  assert.deepEqual(
    earlierExpiries({ ...pair, minutes: [] }, archive, ["2026-12-15"]),
    ["2026-12-22", "2026-12-15"],
  );
});

test("decay starts from one common minute and preserves holes without averaging missing legs", () => {
  const session = (minutes) => ({ ...pair, minutes });
  const aligned = alignDecay([
    session([
      [555, 300],
      [556, 297],
      [557, 296],
      [558, 290],
    ]),
    session([
      [556, 310],
      [558, 304],
    ]),
    session([
      [556, 280],
      [557, 276],
      [558, 278],
    ]),
  ]);
  assert.deepEqual(aligned, {
    first: 556,
    last: 558,
    matched: 2,
    missing: 1,
    points: [
      { minute: 556, changes: [0, 0, 0], average: 0 },
      { minute: 557 },
      { minute: 558, changes: [7, 6, 2], average: 4 },
    ],
  });
  assert.equal(
    alignDecay([session([[555, 300]]), session([[556, 310]])]),
    undefined,
  );
});
