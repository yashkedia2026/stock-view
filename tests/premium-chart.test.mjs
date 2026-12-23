import assert from "node:assert/strict";
import test from "node:test";
import {
  averagePremium,
  premiumAverages,
  premiumChartBars,
} from "../lib/premium-chart.ts";
import { parsePremiumInterval } from "../lib/premium.ts";

const open = 9 * 3600 + 15 * 60;
const nextDay = 86400;
const close = (offset, premium, strike = 100, day = 0) => ({
  time: day + open + offset,
  premium,
  call: strike,
  put: strike,
});

test("a forming candle combines verified minute closes and sampled paired prices", () => {
  const forming = premiumChartBars(
    [close(0, 160), close(60, 162)],
    [close(123, 155), close(126, 168), close(129, 164)],
    5,
  )[0];
  assert.deepEqual(
    [
      forming.time,
      forming.open,
      forming.high,
      forming.low,
      forming.close.premium,
    ],
    [open, 160, 168, 155, 164],
  );
  assert.equal(forming.provisional, true);
  assert.equal(forming.confirmed.premium, 162);
  assert.equal(forming.close.time, open + 129);
});

test("a verified minute supersedes its sample extrema and confirmed gaps stay empty", () => {
  const history = [close(0, 160), close(120, 158)];
  const live = [close(63, 99), close(123, 199), close(183, 162)];
  const plotted = premiumChartBars(history, live, 5);
  assert.equal(plotted.length, 2);
  assert.deepEqual(
    plotted.map((bar) => [
      bar.time,
      bar.open,
      bar.high,
      bar.low,
      bar.close.premium,
      bar.breakBefore,
    ]),
    [
      [open, 160, 160, 160, 160, true],
      [open + 120, 158, 162, 158, 162, true],
    ],
  );
  const reconciled = premiumChartBars([...history, close(180, 159)], live, 5);
  assert.equal(reconciled.at(-1).provisional, false);
  assert.equal(reconciled.at(-1).high, 159);
});

test("ATM switches inside a minute create distinct bars with unique times", () => {
  const plotted = premiumChartBars(
    [close(0, 160)],
    [close(63, 162), close(66, 120, 110), close(69, 121, 110)],
    5,
  );
  assert.equal(plotted.length, 2);
  assert.deepEqual(
    plotted.map((bar) => [bar.time, bar.open, bar.close.premium]),
    [
      [open, 160, 162],
      [open + 66, 120, 121],
    ],
  );
  assert.equal(plotted[1].breakBefore, true);
});

test("averages exclude missing observations and restart on strike or session changes", () => {
  const rows = [
    close(0, 160),
    close(120, 156),
    close(180, 170, 110),
    close(240, 160),
    close(0, 90, 100, nextDay),
    close(60, 92, 100, nextDay),
  ];
  assert.deepEqual(
    [...premiumAverages(rows).values()],
    [160, 158, 170, 160, 90, 91],
  );
  assert.equal(averagePremium(rows), 91);
  assert.equal(averagePremium(rows, { call: 110, put: 110 }), undefined);
  const live = [close(123, 80, 110, nextDay), close(126, 95, 100, nextDay)];
  assert.equal(averagePremium(rows, live.at(-1), live), undefined);
  assert.equal(averagePremium(rows, live.at(-1)), 91);
});

test("three and thirty minute groups align to the applicable session open", () => {
  assert.equal(parsePremiumInterval("3"), 3);
  assert.equal(parsePremiumInterval("30"), 30);
  assert.equal(parsePremiumInterval("6"), undefined);
  assert.equal(parsePremiumInterval(null), undefined);
  const nse = premiumChartBars([close(0, 160), close(60, 162)], [], 30);
  assert.equal(nse[0].time, open);
  const commodity = premiumChartBars([close(0, 160)], [], 30, 9 * 3600);
  assert.equal(commodity[0].time, 9 * 3600);
});
