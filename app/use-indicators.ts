import { useEffect, useMemo, useState } from "react";
import { indexBasket } from "../lib/index-volume";
import { market } from "../lib/account";
import {
  resolvedStudy,
  calculate,
  displayTraces,
  needsDaily,
  needsWarmup,
  type Study,
  type Result,
} from "../lib/indicators";
import {
  commodity,
  expired,
  description,
  tradingHours,
  intervals,
  nowIST,
  startDay,
  type Bar,
  type Interval,
  type Instrument,
} from "../lib/market";

const empty: Bar[] = [];
// A request belongs to one instrument, session and interval, regardless of how
// many indicators use it. A late response must never cross a chart switch.
function useHistory(
  ids: string,
  action: "prior" | "candles",
  interval: Interval,
  session: number,
  enabled: boolean,
  until?: number,
  liveFuture = false,
) {
  const id = [ids, action, interval, session].join("/");
  const [data, setData] = useState<{
    id: string;
    bars: Bar[];
    error?: boolean;
  }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load(initial = false) {
      if (
        liveFuture &&
        !initial &&
        (document.hidden || !tradingHours("NSEFO"))
      ) {
        timer = setTimeout(load, 30000);
        return;
      }
      try {
        const bars = await market<Bar[]>(
          action,
          { ids, interval },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setData({ id, bars });
        if (liveFuture || (until && nowIST() < until + 60))
          timer = setTimeout(load, 30000);
      } catch {
        if (!controller.signal.aborted) {
          setData({ id, bars: empty, error: true });
          timer = setTimeout(load, 60000);
        }
      }
    }
    load(true);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, id, ids, action, interval, until, liveFuture]);
  return enabled && data?.id === id ? data : undefined;
}

function useFutureVolume(symbol: string, interval: Interval, session: number) {
  const [match, setMatch] = useState<{
    symbol: string;
    session: number;
    item?: Instrument;
  }>();
  useEffect(() => {
    if (!symbol) return;
    const controller = new AbortController();
    market<Instrument[]>(
      "futures",
      { segment: "NSEFO", symbols: symbol },
      controller.signal,
    )
      .then(
        (items) =>
          items
            .filter(
              (i) =>
                i.segment === "NSEFO" &&
                i.symbol === symbol &&
                i.kind === "FUT" &&
                i.instrumentType === 1 &&
                i.expiry &&
                !expired(i),
            )
            .sort((a, b) => a.expiry!.localeCompare(b.expiry!))[0],
      )
      .catch(() => undefined)
      .then((item) => {
        if (!controller.signal.aborted) setMatch({ symbol, session, item });
      });
    return () => controller.abort();
  }, [symbol, session]);
  const current =
    match?.symbol === symbol && match.session === session ? match : undefined;
  const item = current?.item;
  const data = useHistory(
    item?.key ?? "",
    "candles",
    interval,
    session,
    !!item,
    undefined,
    true,
  );
  return { item, data, missing: current && !item };
}

export function useIndicators(
  studies: Study[],
  bars: Bar[],
  active: Instrument,
  interval: Interval,
  constituentBars?: Bar[],
) {
  const visible = useMemo(
    () => studies.filter((s) => !s.hidden && !s.excluded?.includes(interval)),
    [studies, interval],
  );
  const session = startDay(bars.at(-1)!.time);
  const futureSymbol =
    indexBasket(active) && visible.some((s) => s.kind === "Volume" && s.futures)
      ? active.symbol
      : "";
  const {
    item: future,
    data: futureBars,
    missing,
  } = useFutureVolume(futureSymbol, interval, startDay(nowIST()));
  const intraday = typeof intervals[interval] === "number";
  const open = commodity(active.segment) ? 32400 : 33300;
  const warm =
    intraday &&
    visible.some((s) => {
      if (s.resolution && s.resolution !== "Chart") return false;
      if (
        s.kind === "Volume" &&
        (constituentBars ||
          (s.futures && futureSymbol) ||
          !bars.some((b) => b.volume > 0))
      )
        return false;
      if (s.kind === "Fib" && s.start != null) return false;
      return needsWarmup(s.kind);
    });
  const daily =
    interval !== "1D" &&
    visible.some(
      (s) => needsDaily(s.kind) || (!!s.resolution && s.resolution !== "Chart"),
    );
  const duration = Math.max(
    0,
    ...visible.filter((s) => s.kind === "ORB").map((s) => s.length),
  );
  const minutes = intraday && interval !== "1m" && duration > 0;
  const prior = useHistory(active.key, "prior", interval, session, warm);
  const days = useHistory(active.key, "candles", "1D", session, daily);
  const opening = useHistory(
    active.key,
    "candles",
    "1m",
    session,
    minutes,
    session + open + duration * 60,
  );
  return useMemo(() => {
    const ctx = {
      instrument: active.key,
      interval,
      open,
      now: nowIST(),
      daily: interval === "1D" ? bars : (days?.bars ?? empty),
      minutes: interval === "1m" ? bars : (opening?.bars ?? empty),
    };
    const earlier = prior?.bars.filter((b) => b.time < bars[0].time) ?? empty;
    const extended = earlier.length ? earlier.concat(bars) : bars;
    return visible.map((study): Result => {
      const { kind } = study;
      if (kind === "Volume" && study.futures && futureSymbol) {
        const contract = future
          ? future.symbol + " " + description(future)
          : undefined;
        if (!futureBars?.bars.length)
          return {
            study,
            pane: true,
            contract,
            traces: [],
            message:
              missing || futureBars
                ? "Futures volume unavailable"
                : "Loading futures volume…",
          };
        const data = futureBars.bars;
        const r = displayTraces(resolvedStudy(study, data, ctx), data);
        const times = new Map(data.map((b, i) => [b.time, i]));
        const indices = bars.map((b) => times.get(b.time) ?? -1);
        for (const trace of r.traces) {
          trace.values = indices.map((i) => trace.values[i] ?? NaN);
          if (trace.colors) trace.colors = indices.map((i) => trace.colors![i]);
        }
        if (!r.traces.some((t) => t.values.some(Number.isFinite)))
          return {
            ...r,
            contract,
            traces: [],
            message: r.message ?? "No matching futures candles",
          };
        return { ...r, pane: true, contract };
      }
      if (
        constituentBars &&
        (["Volume", "AnchoredVWAP", "OBV", "MFI", "CMF", "RelVolume"].includes(
          kind,
        ) ||
          (kind === "VWAP" && intraday))
      ) {
        const step = intervals[interval];
        if (
          kind === "VWAP" &&
          typeof step === "number" &&
          constituentBars.some((b, i) => b.time !== session + open + i * step)
        )
          return {
            study,
            pane: false,
            traces: [],
            message: "Incomplete index price history",
          };
        const result = displayTraces(
          calculate(study, constituentBars, ctx),
          constituentBars,
        );
        if (result.message === "Volume unavailable")
          result.message = "No complete volume bars";
        return result;
      }
      if (
        active.kind === "INDEX" &&
        (kind === "Volume" || kind === "VWAP") &&
        !bars.some((b) => b.volume > 0)
      )
        return {
          study,
          traces: [],
          pane: false,
          message: "Volume unavailable",
        };
      const higher = !!study.resolution && study.resolution !== "Chart";
      const history =
        (needsDaily(kind) || higher) && daily
          ? days
          : kind === "ORB" && minutes
            ? opening
            : undefined;
      const extend = warm && !higher && needsWarmup(kind);
      const result = resolvedStudy(study, extend ? extended : bars, ctx);
      if (extend && earlier.length) {
        for (const trace of result.traces) {
          trace.values = trace.values.slice(earlier.length);
          trace.colors = trace.colors?.slice(earlier.length);
          trace.breaks = trace.breaks
            ?.filter((i) => i >= earlier.length)
            .map((i) => i - earlier.length);
        }
      }
      if (
        ((daily && (needsDaily(kind) || higher)) ||
          (minutes && kind === "ORB")) &&
        !history
      )
        result.message = "Loading history…";
      else if (history?.error)
        result.message = "History unavailable · retrying";
      else if (extend && !prior && kind !== "Volume")
        result.message = "Loading history…";
      else if (extend && prior?.error)
        result.message = "Earlier candles unavailable · retrying";
      else if (
        kind === "Volume" &&
        result.traces.length &&
        !result.traces[0].values.some(Number.isFinite)
      )
        result.message =
          prior || !warm ? "Insufficient candles" : "Loading history…";
      return displayTraces(result, bars);
    });
  }, [
    active.key,
    active.kind,
    constituentBars,
    session,
    intraday,
    futureSymbol,
    future,
    futureBars,
    missing,
    interval,
    bars,
    visible,
    open,
    days,
    opening,
    prior,
    daily,
    minutes,
    warm,
  ]);
}
