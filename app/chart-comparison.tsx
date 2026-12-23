"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CandlestickSeries, ColorType, createChart, LineSeries, type UTCTimestamp } from "lightweight-charts";
import { market } from "../lib/account";
import { relativeStrength } from "../lib/chart-tools";
import { intervals, money, tradingHours, visibleStart, type Bar, type Instrument, type Interval, type RangeName } from "../lib/market";

function useComparisonHistory(item: Instrument | undefined, interval: Interval) {
  const key = item?.key;
  const segment = item?.segment;
  const id = key && `${key}/${interval}`;
  const [result, setResult] = useState<{ id: string; bars?: Bar[]; unavailable?: boolean }>();
  useEffect(() => {
    if (!id || !key || !segment) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let loading = false;
    const refresh = async () => {
      if (signal.aborted || loading || document.hidden) return;
      loading = true;
      try {
        const bars = await market<Bar[]>("candles", { ids: key, interval }, signal);
        if (!signal.aborted) setResult({ id, bars });
      } catch {
        if (!signal.aborted)
          setResult((old) => ({ id, bars: old?.id === id ? old.bars : undefined, unavailable: true }));
      } finally {
        loading = false;
      }
    };
    const timer = window.setInterval(() => {
      if (tradingHours(segment)) void refresh();
    }, 30_000);
    document.addEventListener("visibilitychange", refresh);
    void refresh();
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, segment, key, interval]);
  return result?.id === id ? result : undefined;
}

export function ChartComparison({
  active,
  benchmark,
  mainBars,
  interval,
  range,
  dark,
}: {
  active: Instrument;
  benchmark?: Instrument;
  mainBars: Bar[];
  interval: Interval;
  range: RangeName;
  dark: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof setup>>(null);
  const relative = Boolean(benchmark);
  const result = useComparisonHistory(benchmark ?? active, interval);
  const bars = result?.bars;
  const data = useMemo(() => {
    if (!bars) return [];
    return relative ? relativeStrength(mainBars, bars) : bars;
  }, [mainBars, bars, relative]);
  const matched = relative ? data.filter((point) => "value" in point).length : data.length;
  const last = data.at(-1);
  const baseline = !relative ? undefined : data.find((point) => "value" in point);
  useEffect(() => {
    if (!container.current) return;
    const api = setup(container.current, dark, interval, relative);
    engine.current = api;
    return () => {
      api.chart.remove();
      engine.current = null;
    };
  }, [relative, dark, interval]);

  useEffect(() => {
    const api = engine.current;
    if (!api) return;
    const scale = api.chart.timeScale();
    const previousRange = scale.getVisibleLogicalRange();
    if (api.relative) {
      api.series.setData(data.map((point) => ({
        time: point.time as UTCTimestamp,
        ...("value" in point ? { value: point.value } : {}),
      })));
    } else {
      api.series.setData((bars ?? []).map((bar) => ({ ...bar, time: bar.time as UTCTimestamp })));
    }
    if (!last) return;
    if (previousRange && api.range === range) {
      scale.setVisibleLogicalRange(previousRange);
    } else {
      scale.setVisibleRange({
        from: Math.max(data[0].time, visibleStart(last.time, range)) as UTCTimestamp,
        to: last.time as UTCTimestamp,
      });
      api.range = range;
    }
  }, [data, bars, relative, dark, interval, range, last]);

  return (
    <section className="comparison-chart" aria-label={relative ? "Relative strength chart" : "Timeframe comparison chart"}>
      <header>
        <strong>{relative ? `${active.symbol} / ${benchmark?.symbol} · ${interval}` : `${active.symbol} · ${interval}`}</strong>
        <span role="status">
          {!result ? "Loading candles…" :
            result.unavailable ? (matched ? "Candles delayed" : "Candles unavailable") :
            !matched ? (relative ? "No matching candles" : "No candles available") :
            relative && baseline ? `100 at first matched close · ${new Date(baseline.time * 1000).toISOString().slice(0, 10)}` : ""}
        </span>
      </header>
      <div ref={container} />
    </section>
  );
}

function setup(element: HTMLDivElement, dark: boolean, interval: Interval, relative: boolean) {
  const grid = dark ? "#222936" : "#edf0f5";
  const chart = createChart(element, {
    autoSize: true,
    layout: {
      attributionLogo: false,
      background: { type: ColorType.Solid, color: dark ? "#11151e" : "#ffffff" },
      textColor: dark ? "#a6b1c3" : "#667287",
      fontFamily: "Inter Variable, sans-serif",
      fontSize: 11,
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    timeScale: { timeVisible: typeof intervals[interval] === "number", secondsVisible: false },
    rightPriceScale: { borderVisible: false },
  });
  if (relative) {
    const series = chart.addSeries(LineSeries, {
      color: dark ? "#92a4ff" : "#405ce0",
      lineWidth: 2,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    series.createPriceLine({ price: 100, color: "#8995a8", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    return { chart, series, relative, range: undefined as RangeName | undefined };
  }
  const up = dark ? "#24c5a0" : "#079c80";
  const down = dark ? "#fc6473" : "#ed5260";
  const series = chart.addSeries(CandlestickSeries, {
    upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false,
    priceFormat: { type: "custom", formatter: money, minMove: 0.01 },
  });
  return { chart, series, relative, range: undefined as RangeName | undefined };
}
