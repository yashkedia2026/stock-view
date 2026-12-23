import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  LineSeries,
  type ISeriesApi,
  type IRange,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { EventItem } from "./market-context";
import { bars, same, type Sample, type Layout } from "../lib/premium";
import { countIn } from "../lib/display";
import { money } from "../lib/market";
export const clock = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 16);
export const fmt = (n?: number | null) => (n == null ? "—" : money(n));
export const overlays = {
  none: "Premium only",
  spot: "Spot",
  oi: "Combined OI · qty",
  oiChange: "1m OI change · qty",
  vwap: "CE + PE VWAP",
  difference: "CE − PE",
  synthetic: "Synthetic future",
  future: "Traded future",
  vix: "India VIX",
  ceVolume: "CE volume",
  peVolume: "PE volume",
  ceVWAP: "CE VWAP",
  peVWAP: "PE VWAP",
};
function value(r: Sample, k: string, divisor?: number) {
  switch (k) {
    case "ceVolume":
      return r.ce.size;
    case "peVolume":
      return r.pe.size;
    case "ceVWAP":
      return r.ce.vwap;
    case "peVWAP":
      return r.pe.vwap;
    case "spot":
    case "oi":
    case "oiChange":
      return divisor == null ? r[k] : countIn(r[k], "Lots", divisor);
    case "vwap":
    case "difference":
    case "synthetic":
    case "future":
    case "vix":
      return r[k];
  }
}
export type Perspective = "standard" | "buyer" | "seller";

export function signed(n?: number, digits = 2) {
  if (n == null || !Number.isFinite(n)) return "—";
  return (
    (n > 0 ? "+" : n < 0 ? "−" : "") +
    Math.abs(n).toLocaleString("en-IN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  );
}

export function moveTone(n: number, perspective: Perspective) {
  return n === 0
    ? "neutral"
    : n > 0 !== (perspective === "seller")
      ? "positive"
      : "negative";
}

export const shortDate = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });

function palette(node: HTMLElement) {
  const style = getComputedStyle(node);
  return Object.fromEntries(
    ["bg", "muted", "border", "ink", "accent", "red", "green"].map((key) => [
      key,
      style.getPropertyValue("--" + key).trim(),
    ]),
  );
}
function setup(node: HTMLDivElement) {
  const colors = palette(node);
  const chart = createChart(node, {
    autoSize: true,
    layout: {
      attributionLogo: false,
      background: { type: ColorType.Solid, color: colors.bg },
      textColor: colors.muted,
      fontFamily: "Inter Variable, sans-serif",
      fontSize: 11,
    },
    grid: {
      vertLines: { color: colors.border },
      horzLines: { color: colors.border },
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: false,
      borderColor: colors.border,
      rightOffset: 2,
      minBarSpacing: 1,
      tickMarkFormatter: (time: Time) => clock(Number(time)),
    },
    rightPriceScale: {
      borderVisible: false,
      minimumWidth: 60,
      scaleMargins: { top: 0.14, bottom: 0.1 },
    },
    leftPriceScale: {
      visible: false,
      borderVisible: false,
      scaleMargins: { top: 0.14, bottom: 0.1 },
    },
    crosshair: { mode: CrosshairMode.Normal },
    localization: {
      locale: "en-IN",
      timeFormatter: (time: Time) => clock(Number(time)) + " IST",
    },
    handleScale: { pinch: true, mouseWheel: true },
  });
  // The transparent series anchors markers and provides whitespace for skipped minutes.
  const reference = chart.addSeries(LineSeries, {
    color: "#00000000",
    lastValueVisible: false,
    priceLineVisible: false,
    crosshairMarkerVisible: false,
  });
  const markers = createSeriesMarkers(reference, [], { autoScale: false });
  const candles = chart.addSeries(CandlestickSeries, {
    borderVisible: false,
    lastValueVisible: false,
    priceLineVisible: false,
  });
  return {
    chart,
    candles,
    reference,
    markers,
    lines: [] as ISeriesApi<"Line">[],
    overlays: [] as ISeriesApi<"Line">[],
    values: new Map<number, Sample>(),
    rangeKey: "",
    first: 0,
    setting: false,
    manualRange: false,
  };
}

export function PremiumPlot({
  metric = "premium",
  events,
  rows,
  layout,
  hover,
  setHover,
  domain,
  dark,
  perspective = "standard",
  oiUnit = "qty",
  oiDivisor,
  range,
  onRange,
}: {
  metric?: Layout["panel"];
  events: EventItem[];
  rows: Sample[];
  layout: Layout;
  hover?: number;
  setHover: (t?: number) => void;
  domain: number[];
  dark?: boolean;
  perspective?: Perspective;
  oiUnit?: string;
  oiDivisor?: number;
  range?: IRange<Time>;
  onRange?: (range: IRange<Time> | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef<ReturnType<typeof setup>>(null);
  const hovered = useEffectEvent(setHover);
  const ranged = useEffectEvent((range: IRange<Time> | null) =>
    onRange?.(range),
  );
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const engine = setup(node);
    current.current = engine;
    engine.chart.subscribeCrosshairMove((e) => {
      if (!engine.setting) hovered(e.time == null ? undefined : Number(e.time));
    });
    engine.chart.timeScale().subscribeVisibleTimeRangeChange((next) => {
      if (!engine.setting && engine.manualRange) ranged(next);
    });
    const adjusted = () => {
      engine.manualRange = true;
    };
    const drag = (event: PointerEvent) => {
      if (event.buttons || event.pointerType === "touch") adjusted();
    };
    node.addEventListener("wheel", adjusted, { passive: true, capture: true });
    node.addEventListener("pointermove", drag, {
      passive: true,
      capture: true,
    });
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (engine.manualRange || !engine.values.size) return;
        engine.setting = true;
        engine.chart.timeScale().fitContent();
        engine.setting = false;
      });
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      node.removeEventListener("wheel", adjusted, true);
      node.removeEventListener("pointermove", drag, true);
      current.current = null;
      engine.chart.remove();
    };
  }, []);

  const rangeKey = `${layout.symbol}/${layout.expiry}/${layout.interval}/${layout.call}/${layout.put}/${layout.follow}/${metric}`;
  const series = useMemo(
    () => bars(rows, layout.interval),
    [rows, layout.interval],
  );
  useEffect(() => {
    const engine = current.current;
    const node = host.current;
    if (!engine || !node) return;
    const { chart, candles, reference, markers } = engine;
    const colors = palette(node);
    const up =
      perspective === "seller" && metric === "premium"
        ? colors.red
        : colors.green;
    const down =
      perspective === "seller" && metric === "premium"
        ? colors.green
        : colors.red;
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: colors.bg },
        textColor: colors.muted,
      },
      grid: {
        vertLines: { color: colors.border },
        horzLines: { color: colors.border },
      },
      leftPriceScale: { visible: layout.overlay !== "none" },
    });
    candles.applyOptions({
      upColor: up,
      downColor: down,
      wickUpColor: up,
      wickDownColor: down,
    });
    const values = new Map<number, Sample>();
    const anchor: { time: UTCTimestamp; value?: number }[] = [];
    const notes: SeriesMarker<Time>[] = [];
    const lines: { time: UTCTimestamp; value: number }[][] = [];
    const overlays: typeof lines = [];
    const candleData: {
      time: UTCTimestamp;
      open: number;
      high: number;
      low: number;
      close: number;
    }[] = [];
    let previous: Sample | undefined;
    let overlayGap = true;
    for (const bar of series) {
      const row = bar.close;
      const time = row.time as UTCTimestamp;
      if (previous) {
        const missing = time - previous.time;
        for (
          let at = previous.time + layout.interval * 60;
          at < time && at < previous.time + 1440 * 60;
          at += layout.interval * 60
        ) {
          if (missing > layout.interval * 60)
            anchor.push({ time: at as UTCTimestamp });
        }
      }
      values.set(time, row);
      anchor.push({ time, value: row.premium });
      if (previous && !same(row, previous) && metric === "premium") {
        notes.push({
          time,
          position: "aboveBar",
          color: colors.accent,
          shape: "circle",
          text: "ATM " + row.call,
        });
      }
      if (layout.candles) {
        candleData.push({
          time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: row.premium,
        });
      } else {
        if (bar.breakBefore || !lines.length) lines.push([]);
        lines.at(-1)!.push({ time, value: row.premium });
      }
      const extra = value(row, layout.overlay, oiDivisor);
      if (extra == null) {
        overlayGap = true;
      } else {
        if (overlayGap || bar.breakBefore || !overlays.length)
          overlays.push([]);
        overlays.at(-1)!.push({ time, value: extra });
        overlayGap = false;
      }
      previous = row;
    }
    for (const event of events) {
      const at = Date.parse(event.date) / 1000 + 19800;
      const point = series.find(
        (bar) => at >= bar.start && at < bar.close.time + 60,
      );
      if (point)
        notes.push({
          time: point.close.time as UTCTimestamp,
          position: "belowBar",
          color: colors.accent,
          shape: "square",
          text: event.title,
        });
    }
    engine.values = values;
    engine.setting = true;
    const oldRange = chart.timeScale().getVisibleRange();
    const reset =
      engine.rangeKey !== rangeKey ||
      (engine.first &&
        (domain[0] > engine.first || domain[0] < engine.first - 86400));
    function put(
      group: typeof lines,
      charts: ISeriesApi<"Line">[],
      color: string,
      scale: string,
    ) {
      group.forEach((points, index) => {
        const line =
          charts[index] ??
          chart.addSeries(LineSeries, {
            color,
            priceScaleId: scale,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
        charts[index] = line;
        line.applyOptions({ color, pointMarkersVisible: points.length === 1 });
        line.setData(points);
      });
      for (const item of charts.splice(group.length)) chart.removeSeries(item);
    }
    reference.setData(anchor);
    markers.setMarkers(notes.sort((a, b) => Number(a.time) - Number(b.time)));
    candles.setData(candleData);
    put(lines, engine.lines, colors.ink, "right");
    put(overlays, engine.overlays, colors.accent, "left");
    if (reset) engine.manualRange = false;
    if (!engine.manualRange || !oldRange) chart.timeScale().fitContent();
    engine.rangeKey = rangeKey;
    engine.first = domain[0];
    engine.setting = false;
  }, [
    series,
    layout,
    metric,
    perspective,
    dark,
    events,
    domain,
    rangeKey,
    oiDivisor,
  ]);

  useEffect(() => {
    const engine = current.current;
    if (!engine || !range || !engine.values.size) return;
    const currentRange = engine.chart.timeScale().getVisibleRange();
    if (currentRange?.from === range.from && currentRange?.to === range.to)
      return;
    engine.setting = true;
    engine.chart.timeScale().setVisibleRange(range);
    engine.manualRange = true;
    engine.setting = false;
  }, [range]);

  useEffect(() => {
    const engine = current.current;
    if (!engine) return;
    const row = hover == null ? undefined : engine.values.get(hover);
    engine.setting = true;
    if (row)
      engine.chart.setCrosshairPosition(
        row.premium,
        row.time as UTCTimestamp,
        engine.reference,
      );
    else if (hover == null) engine.chart.clearCrosshairPosition();
    engine.setting = false;
  }, [hover]);

  const selected =
    hover === undefined
      ? rows.at(-1)
      : series.find((bar) => hover === bar.close.time)?.close;
  return (
    <div className="premium-plot">
      <div
        className="premium-canvas"
        aria-label={
          metric === "premium"
            ? "Premium chart"
            : metric === "oi"
              ? "Open interest chart"
              : "Spot price chart"
        }
        ref={host}
      />
      {!series.length && (
        <p className="premium-chart-empty">
          No matching minutes for this session.
        </p>
      )}
      <div className="premium-crosshair">
        {selected ? (
          <>
            <time>{clock(selected.time)} IST</time>
            {metric === "premium" ? (
              <>
                <span>CE {fmt(selected.ce.price)}</span>
                <span>PE {fmt(selected.pe.price)}</span>
              </>
            ) : (
              <span>
                {fmt(selected.premium)} {metric === "oi" ? oiUnit : "pts"}
              </span>
            )}
            {layout.overlay !== "none" && (
              <span className="premium-overlay-label">
                {layout.overlay === "oi"
                  ? "Combined OI · " + oiUnit
                  : layout.overlay === "oiChange"
                    ? "1m OI change · " + oiUnit
                    : overlays[layout.overlay as keyof typeof overlays]}{" "}
                {fmt(value(selected, layout.overlay, oiDivisor))}
              </span>
            )}
          </>
        ) : (
          <span>
            {series.length
              ? "No paired close"
              : "Waiting for paired minute closes"}
          </span>
        )}
      </div>
    </div>
  );
}
