"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  intervals,
  money,
  visibleStart,
  type Bar,
  type Interval,
  type RangeName,
} from "../lib/market";

function setup(
  element: HTMLDivElement,
  dark: boolean,
  interval: Interval,
  setHovered: (time?: number) => void,
) {
  const up = dark ? "#24c5a0" : "#079c80";
  const down = dark ? "#fc6473" : "#ed5260";
  const grid = dark ? "#222936" : "#edf0f5";
  const chart = createChart(element, {
    autoSize: true,
    layout: {
      // The account dialog includes the Lightweight Charts notice and link.
      attributionLogo: false,
      background: {
        type: ColorType.Solid,
        color: dark ? "#11151e" : "#ffffff",
      },
      textColor: dark ? "#a6b1c3" : "#667287",
      fontFamily: "Inter Variable, sans-serif",
      fontSize: 12,
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: {
      borderVisible: false,
      scaleMargins: { top: 0.09, bottom: 0.25 },
      minimumWidth: 74,
    },
    timeScale: {
      timeVisible: typeof intervals[interval] === "number",
      secondsVisible: false,
      borderColor: grid,
      rightOffset: 5,
      fixLeftEdge: false,
      minBarSpacing: 0.5,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: "#8995a8" },
      horzLine: { color: "#8995a8" },
    },
    localization: { locale: "en-IN", priceFormatter: money },
  });
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: up,
    downColor: down,
    wickUpColor: up,
    wickDownColor: down,
    borderVisible: false,
    priceLineStyle: 2,
    priceLineWidth: 1,
  });
  const volume = chart.addSeries(HistogramSeries, {
    priceFormat: { type: "volume" },
    priceScaleId: "volume",
    priceLineVisible: false,
    lastValueVisible: false,
  });
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } });
  const sma = chart.addSeries(LineSeries, {
    color: "#7482f9",
    lineWidth: 2,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: false,
  });
  chart.subscribeCrosshairMove((e) =>
    setHovered(e.time == null ? undefined : Number(e.time)),
  );
  return { chart, candles, volume, sma, up, down };
}

type Props = {
  bars: Bar[];
  interval: Interval;
  range: RangeName;
  dark: boolean;
  average: boolean;
  volume: boolean;
  reset: number;
  counts: ReturnType<typeof import("../lib/display").contractDisplay>;
  points: boolean;
};
export default function Chart({
  bars,
  interval,
  range,
  dark,
  average,
  volume,
  reset,
  counts,
  points,
}: Props) {
  const node = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof setup> | null>(null);
  const [hovered, setHovered] = useState<number>();
  const view = useRef("");
  const previous = useRef<Omit<Props, "counts" | "points"> | null>(null);
  useEffect(() => {
    const current = setup(node.current!, dark, interval, setHovered);
    engine.current = current;
    view.current = "";
    previous.current = null;
    return () => {
      current.chart.remove();
      engine.current = null;
    };
  }, [dark, interval]);
  useEffect(() => {
    const api = engine.current;
    if (!api || !bars.length) return;
    const prev = previous.current;
    previous.current = { bars, interval, range, dark, average, volume, reset };
    const point = (b: Bar) => ({ ...b, time: b.time as UTCTimestamp });
    const volumePoint = (b: Bar) => ({
      time: b.time as UTCTimestamp,
      value: b.volume,
      color: (b.close >= b.open ? api.up : api.down) + "66",
    });
    // A quote only replaces the last candle or appends the next one.
    const last = bars.at(-1)!;
    const oldLast = prev?.bars.at(-1);
    if (
      prev &&
      oldLast &&
      prev.average === average &&
      prev.volume === volume &&
      prev.range === range &&
      prev.reset === reset &&
      ((prev.bars.length === bars.length &&
        oldLast.time === last.time &&
        prev.bars.at(-2) === bars.at(-2)) ||
        (prev.bars.length + 1 === bars.length && oldLast === bars.at(-2)))
    ) {
      api.candles.update(point(last));
      api.volume.update(volumePoint(last));
      if (average && bars.length >= 20)
        api.sma.update({
          time: last.time as UTCTimestamp,
          value: bars.slice(-20).reduce((sum, b) => sum + b.close, 0) / 20,
        });
      return;
    }
    const points = bars.map(point);
    api.candles.setData(points);
    api.volume.setData(bars.map(volumePoint));
    api.volume.applyOptions({ visible: volume });
    api.candles.priceScale().applyOptions({
      scaleMargins: { top: 0.09, bottom: volume ? 0.25 : 0.08 },
    });
    let sum = 0;
    const means = points
      .map((b, i) => {
        sum += b.close - (points[i - 20]?.close ?? 0);
        return { time: b.time, value: sum / 20 };
      })
      .slice(19);
    api.sma.setData(average ? means : []);
    const key = range + interval + reset;
    if (view.current !== key) {
      const from = bars.findIndex(
        (b) => b.time >= visibleStart(last.time, range),
      );
      api.chart.timeScale().setVisibleLogicalRange({
        from: Math.min(from, bars.length - 8) - 0.8,
        to: bars.length + Math.max(1, (bars.length - from) * 0.035),
      });
      view.current = key;
    }
  }, [bars, range, interval, dark, average, volume, reset]);
  const focus =
    (hovered == null ? undefined : bars.find((b) => b.time === hovered)) ??
    bars.at(-1);
  return (
    <div className="graph">
      <div className="legend">
        {focus && (
          <>
            {(
              [
                ["O", focus.open],
                ["H", focus.high],
                ["L", focus.low],
                ["C", focus.close],
              ] as const
            ).map(([k, v]) => (
              <span key={k}>
                {k}
                {k === "O" && (points ? " (pts)" : " (₹)")}{" "}
                <strong className={focus.close >= focus.open ? "rise" : "fall"}>
                  {money(v)}
                </strong>
              </span>
            ))}
            {volume && (
              <span>
                Vol ({counts.unit}){" "}
                <strong>{counts.format(focus.volume)}</strong>
              </span>
            )}
            {average && <span className="average">SMA 20</span>}
          </>
        )}
      </div>
      <div
        className="plot"
        ref={node}
        aria-label="Interactive candlestick chart"
      />
    </div>
  );
}
