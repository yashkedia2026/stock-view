import { useEffect, useMemo, useState } from "react";
import { market } from "../lib/account";
import type { Study } from "../lib/indicators";
import {
  baskets,
  batchSize,
  mergeSession,
  dailyVolumes,
  indexBasket,
  minuteVolumes,
  recentLimit,
  sessionClose,
  sessionOpen,
  type MinutePage,
  type SessionTotal,
  type VolumePoint,
} from "../lib/index-volume";
import {
  nowIST,
  startDay,
  periodStart,
  intervals,
  tradingHours,
  type Bar,
  type Instrument,
  type Interval,
} from "../lib/market";

type Past = { calendar: number[]; points: VolumePoint[] };
type Snapshot = {
  id: string;
  points: Map<number, number>;
  note: string;
  through?: number;
  coveredFrom?: number;
  lastSession?: number;
};
const yearOf = (t: number) => new Date(t * 1000).getUTCFullYear();
const clock = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 16) + " IST";

export function useIndexVolume(
  active: Instrument,
  interval: Interval,
  bars: Bar[] | undefined,
  studies: Study[],
  quoteTime?: number,
  forced = false,
) {
  const today = startDay(nowIST());
  const step = intervals[interval];
  const intraday = typeof step === "number";
  const basket = indexBasket(active);
  const enabled =
    bars?.length &&
    (forced ||
      studies.some(
        (s) =>
          !s.hidden &&
          !s.excluded?.includes(interval) &&
          ((s.kind === "Volume" && !s.futures) ||
            (intraday && s.kind === "VWAP") ||
            ["AnchoredVWAP", "OBV", "MFI", "CMF", "RelVolume"].includes(
              s.kind,
            )),
      ));
  const symbol = enabled ? basket : undefined;
  const current =
    (!!quoteTime &&
      startDay(quoteTime) === today &&
      quoteTime >= today + sessionOpen) ||
    ((intraday || interval === "1D") &&
      startDay(bars?.at(-1)?.time ?? 0) === today);
  const firstYear = yearOf(bars?.[0]?.time ?? today);
  const id = [symbol, today, interval, firstYear].join("/");
  const [live, setLive] = useState<{ key: string; total?: SessionTotal }>();
  const [history, setHistory] = useState<Snapshot>();
  const key = [symbol, today].join("/");
  const session = current && live?.key === key ? live : undefined;
  const snapshot = history?.id === id ? history : undefined;

  useEffect(() => {
    if (!symbol || !current) return;
    const params = { symbol, day: String(today), mode: "session" };
    const controller = new AbortController(),
      { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      if (!document.hidden) {
        const total = await market<SessionTotal>(
          "index-volume",
          params,
          signal,
        ).catch(() => undefined);
        if (signal.aborted) return;
        setLive({ key, total });
        if (
          !tradingHours("NSECM") &&
          total &&
          total.asOf >= today + sessionClose - 60
        )
          return;
      }
      if (nowIST() < today + sessionClose + 300 || document.hidden)
        timer = setTimeout(load, 30000);
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [symbol, key, today, current]);

  useEffect(() => {
    if (!symbol) return;
    const size = baskets[symbol].size;
    const controller = new AbortController(),
      { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const get = <T>(mode: string, args: Record<string, string>) =>
      market<T>(
        "index-volume",
        { mode, symbol, day: String(today), ...args },
        signal,
      );
    function save(points: Map<number, number>, note: string, through?: number) {
      if (!signal.aborted) setHistory({ id, points, note, through });
    }
    async function minutes(step: number) {
      const pages: MinutePage[] = [];
      if (document.hidden || nowIST() < today + sessionOpen + 60) {
        timer = setTimeout(() => minutes(step), 15000);
        return;
      }
      try {
        for (let offset = 0; offset < size; offset += batchSize) {
          signal.throwIfAborted();
          const page = await get<MinutePage>("minutes", {
            offset: String(offset),
          });
          pages.push(page);
          if (signal.aborted) return;
          setHistory((prev) =>
            prev?.id === id && prev.through
              ? prev
              : {
                  id,
                  points: new Map(),
                  note: "Loading shares · " + page.done + "/" + page.total,
                },
          );
        }
        const data = minuteVolumes(pages, today, step);
        save(data.points, "", data.through);
        if (
          data.through >= today + sessionClose &&
          (data.points.size || nowIST() >= today + sessionClose + 300)
        )
          return;
      } catch {
        if (signal.aborted) return;
        setHistory((prev) => ({
          id,
          points: prev?.id === id ? prev.points : new Map(),
          through: prev?.id === id ? prev.through : undefined,
          note:
            nowIST() >= today + sessionClose + 300
              ? "Intraday shares unavailable"
              : "Shares delayed · retrying",
        }));
      }
      if (nowIST() < today + sessionClose + 300)
        timer = setTimeout(() => minutes(step), 90000);
    }
    async function days() {
      const totals = new Map<number, number>(),
        calendar: number[] = [];
      const bucket = (t: number) => periodStart(t, interval);
      let coveredFrom: number | undefined;
      function publish(note: string) {
        if (signal.aborted) return;
        const points = dailyVolumes(calendar, totals, bucket);
        if (coveredFrom != null) {
          for (const time of points.keys())
            if (time < coveredFrom) points.delete(time);
        }
        setHistory({
          id,
          points,
          note,
          coveredFrom,
          lastSession: totals.get(calendar[0]),
        });
      }
      try {
        for (
          let year = yearOf(today);
          year >= Math.max(firstYear, yearOf(today) - 10);
          year--
        ) {
          signal.throwIfAborted();
          const result = await get<Past>("year", { year: String(year) });
          coveredFrom = Date.UTC(year, 0, 1) / 1000;
          calendar.push(...result.calendar);
          for (const [time, qty] of result.points) totals.set(time, qty);
          if (
            result.calendar.length &&
            !result.points.length &&
            calendar.length >= recentLimit
          )
            break;
          publish("Loading NSE history…");
        }
        // The daily closing files provide a bounded fallback if NSE's
        // historical turnover service is missing or incomplete.
        for (
          let offset = 0;
          offset < Math.min(recentLimit, calendar.length);
          offset += batchSize
        ) {
          signal.throwIfAborted();
          if (
            calendar
              .slice(offset, offset + batchSize)
              .every((t) => totals.has(t))
          )
            continue;
          const recent = await get<VolumePoint[]>("recent", {
            offset: String(offset),
          });
          for (const [time, qty] of recent) totals.set(time, qty);
          publish("Loading NSE history…");
        }
        publish("");
      } catch {
        publish("NSE history incomplete");
      }
    }
    if (typeof step === "number") minutes(step);
    else days();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, symbol, today, step, firstYear, interval]);

  return useMemo(() => {
    if (!symbol || !bars?.length) return undefined;
    const past = snapshot?.points ?? new Map<number, number>();
    const total = session?.total;
    const latest = periodStart(today, interval);
    const points =
      !intraday && current
        ? mergeSession(
            past,
            today,
            latest,
            snapshot?.coveredFrom,
            total?.shares,
          )
        : past;
    const data = bars.map((b) => ({ ...b, volume: points.get(b.time) ?? NaN }));
    const asOf = intraday ? snapshot?.through : total?.asOf;
    const missing = data.some(
      (b) =>
        !Number.isFinite(b.volume) &&
        (!intraday ||
          Math.min(b.time + step, today + sessionClose) <= (asOf ?? 0)),
    );
    const note = snapshot?.note ?? "Loading shares…";
    const status = [
      asOf ? (intraday ? "Minutes through " : "As of ") + clock(asOf) : "",
      current && session && !total ? "Session shares unavailable" : "",
      note || (missing ? "Gaps in volume" : ""),
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      data,
      status,
      shares: total?.shares ?? (!current ? snapshot?.lastSession : undefined),
      sessionTime: total?.asOf ? clock(total.asOf) : undefined,
    };
  }, [
    bars,
    symbol,
    snapshot,
    session,
    current,
    interval,
    intraday,
    step,
    today,
  ]);
}
