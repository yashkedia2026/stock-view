import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
} from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  LineSeries,
  LineStyle,
  type CandlestickData,
  type ISeriesApi,
  type WhitespaceData,
  type IPaneApi,
  type IRange,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { EventItem } from "./market-context";
import {
  parsePremiumInterval,
  same,
  type Sample,
  type Layout,
} from "../lib/premium";
import {
  premiumAverages,
  premiumChartBars,
  retainsPremiumAverage,
  type ChartBar,
} from "../lib/premium-chart";
import { countIn, formatCount, type NumberStyle } from "../lib/display";
import { money } from "../lib/market";
export const clock = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 16);
export const fmt = (n?: number | null) => (n == null ? "—" : money(n));
export const overlays = {
  none: "Premium only",
  spot: "Spot",
  average: "Average premium",
  oi: "Combined OI · qty",
  oiChange: "1m OI change · qty",
  vwap: "CE + PE VWAP",
  difference: "CE − PE",
  synthetic: "Pair synthetic future",
  future: "Traded future",
  vix: "India VIX",
  ceVolume: "CE volume",
  peVolume: "PE volume",
  ceVWAP: "CE VWAP",
  peVWAP: "PE VWAP",
};
export type OverlayKey = Exclude<keyof typeof overlays, "none">;
export const overlayChoices = Object.keys(overlays).filter(
  (key): key is OverlayKey => key !== "none",
);
const panes = ["vix", "oi", "change", "volume"] as const;
type PaneKey = (typeof panes)[number];

function groupOf(key: OverlayKey): "right" | "left" | PaneKey {
  if (key === "spot" || key === "future" || key === "synthetic") return "left";
  if (key === "oi") return "oi";
  if (key === "oiChange") return "change";
  if (key === "vix") return "vix";
  if (key === "ceVolume" || key === "peVolume") return "volume";
  return "right";
}

function isCountOverlay(key: OverlayKey) {
  const group = groupOf(key);
  return group === "oi" || group === "change" || group === "volume";
}

function overlayColor(key: OverlayKey, dark?: boolean) {
  const colors: Record<OverlayKey, [string, string]> = {
    spot: ["#969fff", "#405ce0"],
    average: ["#b4bdca", "#5a6680"],
    oi: ["#5ac5aa", "#087b61"],
    oiChange: ["#f1ac77", "#a74d12"],
    vwap: ["#eec476", "#895d12"],
    difference: ["#bd9de9", "#7943b1"],
    synthetic: ["#5ac5aa", "#087b61"],
    future: ["#70b8ec", "#216c9d"],
    vix: ["#e790ac", "#bf426b"],
    ceVolume: ["#5ac5aa", "#087b61"],
    peVolume: ["#e790ac", "#bf426b"],
    ceVWAP: ["#5ac5aa", "#087b61"],
    peVWAP: ["#e790ac", "#bf426b"],
  };
  return colors[key][dark === false ? 1 : 0];
}

function value(r: Sample, k: OverlayKey, divisor?: number) {
  switch (k) {
    case "ceVolume":
      return r.ce.size;
    case "peVolume":
      return r.pe.size;
    case "ceVWAP":
      return r.ce.vwap;
    case "peVWAP":
      return r.pe.vwap;
    case "oi":
    case "oiChange":
      return divisor == null ? r[k] : countIn(r[k], "Lots", divisor);
    case "spot":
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
    pending: [] as ISeriesApi<"Line">[],
    overlayLines: new Map<OverlayKey, ISeriesApi<"Line">[]>(),
    panes: new Map<PaneKey, IPaneApi<Time>>(),
    values: new Map<number, ChartBar>(),
    rangeKey: "",
    first: 0,
    setting: false,
    manualRange: false,
  };
}

const noSamples: readonly Sample[] = [];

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
  countFormat = "Indian",
  selectedOverlays,
  liveSamples = noSamples,
  averageRows,
  sessionOpen,
  onBaseline,
  baselineTime,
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
  countFormat?: NumberStyle;
  selectedOverlays?: readonly OverlayKey[];
  liveSamples?: readonly Sample[];
  averageRows?: readonly Sample[];
  sessionOpen?: number;
  onBaseline?: (row: Sample) => void;
  baselineTime?: number;
  range?: IRange<Time>;
  onRange?: (range: IRange<Time> | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef<ReturnType<typeof setup>>(null);
  const hovered = useEffectEvent(setHover);
  const chooseBaseline = useEffectEvent((row: Sample) => onBaseline?.(row));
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
    engine.chart.subscribeClick((e) => {
      const row =
        e.time == null
          ? undefined
          : engine.values.get(Number(e.time))?.confirmed;
      if (row && !engine.setting) chooseBaseline(row);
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

  const interval = parsePremiumInterval(layout.interval) ?? 1;
  const rangeKey = `${layout.instrumentKey ?? layout.symbol}/${layout.expiry}/${layout.interval}/${layout.call}/${layout.put}/${layout.follow}/${metric}`;
  const series = useMemo(
    () => premiumChartBars(rows, liveSamples, interval, sessionOpen),
    [rows, liveSamples, interval, sessionOpen],
  );
  const enabled = useMemo(
    () =>
      [...new Set(selectedOverlays ?? [layout.overlay])].filter(
        (key): key is OverlayKey => overlayChoices.includes(key as OverlayKey),
      ),
    [selectedOverlays, layout.overlay],
  );
  const activePanes = useMemo(
    () =>
      panes.filter((pane) =>
        enabled.some(
          (key) =>
            groupOf(key) === pane &&
            series.some((bar) =>
              Number.isFinite(value(bar.close, key, oiDivisor)),
            ),
        ),
      ),
    [enabled, series, oiDivisor],
  );
  const source = averageRows ?? rows;
  const averages = useMemo(() => premiumAverages(source), [source]);
  const latestConfirmed = source.at(-1);
  function overlayValue(bar: ChartBar, key: OverlayKey) {
    if (key !== "average") return value(bar.close, key, oiDivisor);
    const known = bar.confirmed ?? latestConfirmed;
    return known && retainsPremiumAverage(known, bar.close, liveSamples)
      ? averages.get(known.time)
      : undefined;
  }
  useEffect(() => {
    const engine = current.current;
    const node = host.current;
    if (!engine || !node) return;

    const { chart, candles, reference, markers } = engine;
    const colors = palette(node);
    const seller = perspective === "seller" && metric === "premium";
    const up = seller ? colors.red : colors.green;
    const down = seller ? colors.green : colors.red;
    const oldRange = chart.timeScale().getVisibleRange();
    const reset =
      engine.rangeKey !== rangeKey ||
      (engine.first &&
        (domain[0] > engine.first || domain[0] < engine.first - 86400));

    engine.setting = true;
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: colors.bg },
        textColor: colors.muted,
      },
      grid: {
        vertLines: { color: colors.border },
        horzLines: { color: colors.border },
      },
      leftPriceScale: {
        visible: enabled.some((key) => groupOf(key) === "left"),
      },
    });
    candles.applyOptions({
      upColor: up,
      downColor: down,
      wickUpColor: up,
      wickDownColor: down,
    });

    // Keep a continuous timeline while breaking series at unpaired minutes
    // and ATM switches. The active bar uses a dashed line or a muted candle.
    type Point = { time: UTCTimestamp; value: number };
    const values = new Map<number, ChartBar>();
    const anchor: (Point | WhitespaceData<UTCTimestamp>)[] = [];
    const notes: SeriesMarker<Time>[] = [];
    const lines: Point[][] = [];
    const pending: Point[][] = [];
    const candleData: CandlestickData<UTCTimestamp>[] = [];
    const extras = new Map(enabled.map((key) => [key, [] as Point[][]]));
    const gaps = new Set(enabled);
    let previous: ChartBar | undefined;
    for (const bar of series) {
      const row = bar.close;
      const time = bar.time as UTCTimestamp;
      if (previous && bar.breakBefore) {
        const step = interval * 60;
        for (
          let at = previous.time + step;
          at < time && at < previous.time + 86400;
          at += step
        ) {
          anchor.push({ time: at as UTCTimestamp });
        }
      }
      values.set(time, bar);
      anchor.push({ time, value: row.premium });
      if (previous && !same(row, previous.close) && metric === "premium") {
        notes.push({
          time,
          position: "aboveBar",
          color: colors.accent,
          shape: "circle",
          text: "ATM " + row.call,
        });
      }
      if (layout.candles) {
        const color = row.premium >= bar.open ? up : down;
        candleData.push({
          time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: row.premium,
          ...(bar.provisional && {
            color: color + "88",
            wickColor: color + "AA",
          }),
        });
      } else {
        const segments = bar.provisional ? pending : lines;
        if (
          bar.breakBefore ||
          previous?.provisional !== bar.provisional ||
          !segments.length
        ) {
          const bridge =
            bar.provisional &&
            previous &&
            !previous.provisional &&
            !bar.breakBefore;
          segments.push(
            bridge && previous
              ? [
                  {
                    time: previous.time as UTCTimestamp,
                    value: previous.close.premium,
                  },
                ]
              : [],
          );
        }
        segments.at(-1)!.push({ time, value: row.premium });
      }
      for (const [key, parts] of extras) {
        const extra = overlayValue(bar, key);
        if (extra == null || !Number.isFinite(extra)) gaps.add(key);
        else {
          if (gaps.delete(key) || bar.breakBefore || !parts.length)
            parts.push([]);
          parts.at(-1)!.push({ time, value: extra });
        }
      }
      previous = bar;
    }
    const provisional = series.at(-1);
    if (provisional?.provisional) {
      notes.push({
        time: provisional.time as UTCTimestamp,
        position: "aboveBar",
        color: colors.accent,
        size: 0,
        shape: "circle",
        text: "Forming",
      });
    }
    const baseline = series.find(
      (bar) =>
        baselineTime != null &&
        bar.confirmed &&
        baselineTime >= bar.start &&
        baselineTime <= bar.confirmed.time,
    );
    if (baseline) {
      notes.push({
        time: baseline.time as UTCTimestamp,
        position: "belowBar",
        color: colors.accent,
        shape: "square",
        text: "Baseline",
      });
    }
    for (const event of events) {
      const at = Date.parse(event.date) / 1000 + 19800;
      const point = series.find(
        (bar) => at >= bar.start && at < bar.close.time + 60,
      );
      if (point)
        notes.push({
          time: point.time as UTCTimestamp,
          position: "belowBar",
          color: colors.accent,
          shape: "square",
          text: event.title,
        });
    }
    function put(
      parts: Point[][],
      charts: ISeriesApi<"Line">[],
      color: string,
      scale: "left" | "right",
      style = LineStyle.Solid,
      pane?: IPaneApi<Time>,
      counts = false,
    ) {
      parts.forEach((points, index) => {
        const options = {
          color,
          priceScaleId: scale,
          lineWidth: 2 as const,
          lineStyle: style,
          priceLineVisible: false,
          lastValueVisible: false,
        };
        const line =
          charts[index] ?? (pane ?? chart).addSeries(LineSeries, options);
        charts[index] = line;
        line.applyOptions({
          ...options,
          pointMarkersVisible: points.length === 1,
          ...(counts && {
            priceFormat: {
              type: "custom" as const,
              minMove: 1,
              formatter: (number: number) => formatCount(number, countFormat),
            },
          }),
        });
        line.setData(points);
      });
      for (const item of charts.splice(parts.length)) chart.removeSeries(item);
    }
    engine.values = values;
    reference.setData(anchor);
    markers.setMarkers(notes.sort((a, b) => Number(a.time) - Number(b.time)));
    candles.setData(candleData);
    put(lines, engine.lines, colors.ink, "right");
    put(pending, engine.pending, colors.accent, "right", LineStyle.Dashed);

    for (const [key, charts] of engine.overlayLines) {
      if (enabled.includes(key)) continue;
      for (const item of charts) chart.removeSeries(item);
      engine.overlayLines.delete(key);
    }
    for (const [name, pane] of engine.panes) {
      if (activePanes.includes(name)) continue;
      chart.removePane(pane.paneIndex());
      engine.panes.delete(name);
    }
    activePanes.forEach((name, i) => {
      const pane = engine.panes.get(name) ?? chart.addPane(true);
      if (!engine.panes.has(name)) pane.setHeight(88);
      engine.panes.set(name, pane);
      if (pane.paneIndex() !== i + 1) pane.moveTo(i + 1);
    });
    for (const [key, parts] of extras) {
      const charts = engine.overlayLines.get(key) ?? [];
      const group = groupOf(key);
      const standalone = group !== "left" && group !== "right";
      put(
        parts,
        charts,
        overlayColor(key, dark),
        group === "left" ? "left" : "right",
        key === "average" || key === "vwap"
          ? LineStyle.Dashed
          : LineStyle.Solid,
        standalone ? engine.panes.get(group) : undefined,
        isCountOverlay(key),
      );
      engine.overlayLines.set(key, charts);
    }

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
    countFormat,
    enabled,
    activePanes,
    averages,
    latestConfirmed,
    liveSamples,
    interval,
    baselineTime,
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
    const bar = hover == null ? undefined : engine.values.get(hover);
    engine.setting = true;
    if (bar)
      engine.chart.setCrosshairPosition(
        bar.close.premium,
        bar.time as UTCTimestamp,
        engine.reference,
      );
    else if (hover == null) engine.chart.clearCrosshairPosition();
    engine.setting = false;
  }, [hover, series]);

  const selectedBar =
    hover === undefined
      ? series.at(-1)
      : series.find((bar) => hover === bar.time);
  const selected = selectedBar?.close;
  return (
    <div className="premium-plot">
      <div
        className="premium-canvas"
        style={
          {
            "--premium-overlay-height": activePanes.length * 88 + "px",
          } as CSSProperties
        }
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
            <time>
              {selectedBar?.provisional
                ? new Date(selected.time * 1000).toISOString().slice(11, 19)
                : clock(selected.time)}{" "}
              IST
            </time>
            {selectedBar?.provisional && <span>Forming · sampled</span>}
            {onBaseline && selectedBar?.confirmed && (
              <button onClick={() => onBaseline(selectedBar.confirmed!)}>
                Use {clock(selectedBar.confirmed.time)} close as baseline
              </button>
            )}
            {metric === "premium" ? (
              <>
                <span>CE {fmt(selected.ce.price)}</span>
                <span>PE {fmt(selected.pe.price)}</span>
              </>
            ) : (
              <span>
                {metric === "oi"
                  ? formatCount(selected.premium, countFormat) + " " + oiUnit
                  : fmt(selected.premium) + " pts"}
              </span>
            )}
            {selectedBar &&
              enabled.map((key) => (
                <span key={key} style={{ color: overlayColor(key, dark) }}>
                  {key === "oi"
                    ? "Combined OI · " + oiUnit
                    : key === "oiChange"
                      ? "1m OI change · " + oiUnit
                      : overlays[key]}{" "}
                  {isCountOverlay(key)
                    ? formatCount(overlayValue(selectedBar, key), countFormat)
                    : fmt(overlayValue(selectedBar, key))}
                </span>
              ))}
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
