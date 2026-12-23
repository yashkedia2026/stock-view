"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  intervals,
  money,
  visibleStart,
  type Bar,
  type Instrument,
  type Interval,
  type RangeName,
} from "../lib/market";

import { Popover } from "radix-ui";
import {
  Eye,
  EyeOff,
  SlidersHorizontal,
  X,
  Maximize2,
  Minimize2,
  Minus,
  Ellipsis,
  ChevronUp,
  ChevronDown,
  Info,
  GripVertical,
  PencilRuler,
} from "lucide-react";
import { formatCount } from "../lib/display";
import {
  study,
  studyName,
  pivotPeriod,
  type Study,
  type Result,
  type IndicatorSettings,
} from "../lib/indicators";
import { useIndicators } from "./use-indicators";
import { chartStudies } from "./chart-studies";
import { useChartTools } from "./use-chart-tools";
import { ChartToolsPanel, noChartAlerts, useChartAlerts } from "./chart-tools-panel";
import { ChartPanelGrid } from "./chart-panel-grid";
import { ChartComparison } from "./chart-comparison";
import { expired } from "../lib/market";
import type { ChartAlert, Drawing } from "../lib/chart-tools";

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
      panes: { separatorColor: grid, separatorHoverColor: "#657efa55" },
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
    localization: { locale: "en-IN" },
  });
  const candles = chart.addSeries(CandlestickSeries, {
    priceFormat: { type: "custom", formatter: money, minMove: 0.01 },
    upColor: up,
    downColor: down,
    wickUpColor: up,
    wickDownColor: down,
    borderVisible: false,
    priceLineStyle: 2,
    priceLineWidth: 1,
  });
  chart.subscribeCrosshairMove((e) =>
    setHovered(e.time == null ? undefined : Number(e.time)),
  );
  return { chart, candles, ...chartStudies(chart) };
}

type Props = {
  bars: Bar[];
  indexVolume?: ReturnType<typeof import("./use-index-volume").useIndexVolume>;
  interval: Interval;
  range: RangeName;
  dark: boolean;
  settings: IndicatorSettings;
  change: (next: IndicatorSettings) => void;
  dataWindow: boolean;
  closeData: () => void;
  templates: () => void;
  active: Instrument;
  onEdit: (id: string) => void;
  reset: number;
  counts: ReturnType<typeof import("../lib/display").contractDisplay>;
  points: boolean;
  watchlist?: Instrument[];
  drawings?: Drawing[];
  changeDrawings?: (drawings: Drawing[]) => void;
  alertRules?: readonly ChartAlert[];
  changeAlertRules?: (alerts: ChartAlert[]) => void;
  notifyAlert?: (id: string, message: string, time: number) => void;
};
export default function Chart({
  bars,
  indexVolume,
  interval,
  range,
  dark,
  settings,
  change,
  dataWindow,
  closeData,
  templates,
  active,
  onEdit,
  reset,
  counts,
  points,
  watchlist = [],
  drawings,
  changeDrawings,
  alertRules = noChartAlerts,
  changeAlertRules,
  notifyAlert,
}: Props) {
  const { studies, sizes } = settings;
  const results = useIndicators(
    studies,
    bars,
    active,
    interval,
    indexVolume?.data,
  );
  const overlays = results.filter((r) => !r.pane && r.traces.length);
  const volume = overlays.some((r) => r.study.kind === "Volume");
  const panes = results.filter((r) => r.pane && r.traces.length);
  const paneIds = ["price", ...panes.map((r) => r.study.id)];
  const [large, setLarge] = useState<string>();
  const dragged = useRef<string | undefined>(undefined);
  const [collapsed, collapse] = useState<string[]>([]);
  const [quiet, setQuiet] = useState(false);
  const [tops, setTops] = useState<number[]>([]);
  const zoom = large && paneIds.includes(large) ? large : undefined;
  const maximize = (id: string) => setLarge(zoom === id ? undefined : id);
  const onDouble = useEffectEvent((series?: object, paneIndex = 0) => {
    const id = series && engine.current?.ids.get(series);
    if (id) onEdit(id);
    else if (paneIds.length > 1) maximize(paneIds[paneIndex]);
  });
  const node = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof setup> | null>(null);
  const [hovered, setHovered] = useState<number>();
  const [advanced, setAdvanced] = useState(false);
  const [second, setSecond] = useState<Interval>();
  const [bench, setBench] = useState("");
  const view = useRef("");
  const previous = useRef<
    (Pick<Props, "bars" | "range" | "reset"> & { volume: boolean }) | null
  >(null);
  useEffect(() => {
    const current = setup(node.current!, dark, interval, setHovered);
    engine.current = current;
    current.chart.subscribeDblClick((e) =>
      onDouble(e.hoveredInfo?.series, e.paneIndex),
    );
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
    previous.current = { bars, range, volume, reset };
    const point = (b: Bar) => ({ ...b, time: b.time as UTCTimestamp });
    // A quote only replaces the last candle or appends the next one.
    const last = bars.at(-1)!;
    const oldLast = prev?.bars.at(-1);
    if (
      prev &&
      oldLast &&
      prev.volume === volume &&
      prev.range === range &&
      prev.reset === reset &&
      ((prev.bars.length === bars.length &&
        oldLast.time === last.time &&
        prev.bars.at(-2) === bars.at(-2)) ||
        (prev.bars.length + 1 === bars.length && oldLast === bars.at(-2)))
    ) {
      api.candles.update(point(last));

      return;
    }
    const points = bars.map(point);
    api.candles.setData(points);

    api.candles.priceScale().applyOptions({
      scaleMargins: { top: 0.09, bottom: volume ? 0.25 : 0.08 },
    });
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
  }, [bars, range, interval, dark, volume, reset]);
  const layout = JSON.stringify([paneIds, sizes, zoom, collapsed, counts.unit]);
  const lastLayout = useRef("");
  const formatter = useRef(counts.average);
  useEffect(() => {
    const api = engine.current!;
    const scale = api.chart.timeScale();
    const previousRange = scale.getVisibleLogicalRange();
    formatter.current = counts.average;
    const changed = api.render(results, bars, (n) => formatter.current(n));
    if (!changed && lastLayout.current === layout) return;
    lastLayout.current = layout;
    const all = api.chart.panes();
    all.forEach((p, i) => {
      const id = paneIds[i],
        k = panes[i - 1]?.study.kind;
      const defaultSize = !i ? 55 : k === "Volume" ? 12 : k === "RSI" ? 15 : 18;
      p.setStretchFactor(sizes?.[id] || defaultSize);
      if (!p.visible()) p.setVisible(true);
    });
    all.forEach((p, i) => {
      if (zoom ? paneIds[i] !== zoom : collapsed.includes(paneIds[i]))
        p.setVisible(false);
    });
    if (previousRange && changed) scale.setVisibleLogicalRange(previousRange);
  }, [dark, results, bars, layout]);
  // Read pane positions after the chart has laid out its native separators.
  const persistSizes = useEffectEvent(() => {
    const all = engine.current?.chart.panes();
    if (!all || zoom || all.length !== paneIds.length) return;
    const next = { ...sizes };
    all.forEach((p, i) => (next[paneIds[i]] = p.getStretchFactor()));
    change({ ...settings, sizes: next });
  });
  useEffect(() => {
    const api = engine.current!;
    const root = node.current!;
    let initial: number[] | undefined;
    const factors = () => api.chart.panes().map((p) => p.getStretchFactor());
    const start = () => {
      initial = factors();
    };
    const stop = () => {
      if (
        initial &&
        initial.length === api.chart.panes().length &&
        initial.some((v, i) => v !== factors()[i])
      )
        persistSizes();
      initial = undefined;
    };
    function measure() {
      const y = root.getBoundingClientRect().top;
      const offsets = api.chart
        .panes()
        .map((p) => (p.getHTMLElement()?.getBoundingClientRect().top ?? y) - y);
      setTops((old) =>
        JSON.stringify(old) === JSON.stringify(offsets) ? old : offsets,
      );
    }
    const observer = new ResizeObserver(measure);
    const frame = requestAnimationFrame(() => {
      observer.observe(root);
      api.chart.panes().forEach((p) => {
        const el = p.getHTMLElement();
        if (el) observer.observe(el);
      });
      measure();
    });
    root.addEventListener("pointerdown", start, true);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener("pointerdown", start, true);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [layout, dark, interval]);
  const chartTools = useChartTools({
    engine, node, bars, active, dark, interval, indexVolume, drawings,
    changes: changeDrawings,
    monitorVolume: alertRules.some((rule) => rule.source === "relative-volume" && rule.interval === interval),
  });
  useChartAlerts(alertRules, active, interval, bars, chartTools.volumeBars, results, notifyAlert);
  const benchmarks = watchlist.filter((item) =>
    item.key !== active.key && !item.unavailable && !expired(item));
  const benchmark = benchmarks.find((item) => item.key === bench);
  const at = hovered == null ? -1 : bars.findIndex((b) => b.time === hovered);
  const index = at < 0 ? bars.length - 1 : at;
  const focus = bars[index];
  const timestamp = focus
    ? new Date(focus.time * 1000).toLocaleString("en-GB", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "2-digit",
        ...(typeof intervals[interval] === "number"
          ? { hour: "2-digit", minute: "2-digit" }
          : {}),
      })
    : "";
  const update = (items: Study[]) => change({ ...settings, studies: items });
  const replace = (s: Study) =>
    update(studies.map((t) => (s.id === t.id ? s : t)));
  function move(id: string, target: string) {
    const items = [...studies],
      from = items.findIndex((s) => s.id === id),
      to = items.findIndex((s) => s.id === target);
    if (from < 0 || to < 0 || from === to) return;
    items.splice(to, 0, ...items.splice(from, 1));
    update(items);
  }
  function name(r: Result) {
    const s = r.study;
    if (["OBV", "MFI", "CMF", "RelVolume", "AnchoredVWAP"].includes(s.kind))
      return studyName(s) + (indexVolume ? " · Constituent shares" : " · Traded volume");
    if (s.kind === "Volume" && indexVolume && !s.futures)
      return "Vol · Constituent shares";
    if (s.kind === "Volume")
      return (
        (r.contract ?? "") + " Vol · " + (r.contract ? "Qty" : counts.unit)
      );
    if (s.kind === "Pivots")
      return (s.pivotType ?? "Traditional") + " · " + pivotPeriod(s, interval);
    return (
      studyName(s) +
      (s.resolution && s.resolution !== "Chart" ? " · " + s.resolution : "")
    );
  }
  function values(r: Result, full = false) {
    return r.traces.map((t) => {
      const v = t.values[index];
      const value = !Number.isFinite(v)
        ? "—"
        : r.study.kind === "Volume"
          ? r.contract
            ? formatCount(v, "Indian")
            : counts.average(v)
          : money(v);
      return (
        <span
          key={t.name}
          title={t.name}
          style={{ color: t.colors?.[index]?.slice(0, 7) ?? t.color }}
        >
          {(full || r.traces.length > 1) && (
            <small>
              {t.name === "Vol MA" ? "MA " + r.study.length : t.name}
            </small>
          )}{" "}
          {value}
        </span>
      );
    });
  }
  function header(r: Result) {
    const s = r.study,
      id = s.id,
      title = name(r),
      i = paneIds.indexOf(id);
    return (
      <div key={id} className="pane-heading">
        {i > 0 && panes.length > 1 && (
          <span
            className="grip"
            title="Drag to reorder"
            draggable
            onDragStart={(e) => {
              dragged.current = id;
              e.dataTransfer.setData("application/x-stockview", id);
            }}
            onDragEnd={() => {
              dragged.current = undefined;
            }}
          >
            <GripVertical size={14} />
          </span>
        )}
        <button
          className="pane-title"
          aria-label={"Edit " + studyName(s)}
          title="Edit settings"
          onClick={() => onEdit(id)}
        >
          {title}
        </button>
        <div className="pane-values">
          {r.message ? (
            <small>{r.message}</small>
          ) : r.traces.length > 3 ? null : (
            values(r)
          )}
        </div>
        <div className="pane-actions">
          <button
            title="Hide"
            aria-label={"Hide " + studyName(s)}
            onClick={() => replace({ ...s, hidden: true })}
          >
            <Eye />
          </button>
          <button
            title="Settings"
            aria-label={"Settings for " + title}
            onClick={() => onEdit(id)}
          >
            <SlidersHorizontal />
          </button>
          {i > 0 && (
            <>
              <button
                title="Collapse pane"
                onClick={() => {
                  collapse([...collapsed, id]);
                  setLarge(undefined);
                }}
              >
                <Minus />
              </button>
              <button
                title={zoom ? "Restore panes" : "Maximize pane"}
                onClick={() => maximize(id)}
              >
                {zoom ? <Minimize2 /> : <Maximize2 />}
              </button>
            </>
          )}
          <Popover.Root>
            <Popover.Trigger title="More actions">
              <Ellipsis />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                className="menu study-menu"
                sideOffset={5}
                collisionPadding={8}
              >
                <Popover.Close
                  className="touch-action"
                  onClick={() => onEdit(id)}
                >
                  Settings
                </Popover.Close>
                <Popover.Close
                  className="touch-action"
                  onClick={() => replace({ ...s, hidden: true })}
                >
                  Hide
                </Popover.Close>
                {i > 0 && (
                  <>
                    <Popover.Close
                      className="touch-action"
                      onClick={() => {
                        collapse([...collapsed, id]);
                        setLarge(undefined);
                      }}
                    >
                      Collapse pane
                    </Popover.Close>
                    <Popover.Close
                      className="touch-action"
                      onClick={() => maximize(id)}
                    >
                      {zoom ? "Restore panes" : "Maximize pane"}
                    </Popover.Close>
                  </>
                )}
                <Popover.Close
                  onClick={() =>
                    update([...studies, { ...s, id: crypto.randomUUID() }])
                  }
                >
                  Duplicate
                </Popover.Close>
                {i > 1 && (
                  <Popover.Close onClick={() => move(id, paneIds[i - 1])}>
                    Move up
                  </Popover.Close>
                )}
                {i > 0 && i < panes.length && (
                  <Popover.Close onClick={() => move(id, paneIds[i + 1])}>
                    Move down
                  </Popover.Close>
                )}
                <Popover.Close onClick={() => replace(study(s.kind, s.id))}>
                  Reset defaults
                </Popover.Close>
                <Popover.Close onClick={templates}>
                  Save setup as template
                </Popover.Close>
                <Popover.Close
                  className="touch-action"
                  onClick={() => update(studies.filter((t) => t.id !== id))}
                >
                  Remove
                </Popover.Close>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <button
            title="Remove"
            aria-label={"Remove " + studyName(s)}
            onClick={() => update(studies.filter((t) => t.id !== id))}
          >
            <X />
          </button>
        </div>
      </div>
    );
  }
  const missing = results.filter((r) => !r.traces.length);
  const plot = (
    <div
      className="pane-stack"
      data-drawing-tool={chartTools.tool || undefined}
      onDragOver={(e) => {
        if (dragged.current) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!dragged.current) return;
        e.preventDefault();
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        const target = paneIds
          .filter((id, i) => i > 0 && !collapsed.includes(id) && tops[i] <= y)
          .at(-1);
        if (target) move(dragged.current, target);
      }}
      style={{
        minHeight: zoom
          ? 200
          : 155 +
            panes.filter((r) => !collapsed.includes(r.study.id)).length * 82,
      }}
    >
      <div className="plot" ref={node} aria-label="Interactive candlestick chart" />
      {!quiet && (!zoom || zoom === "price") && (
        <div className="pane-heads overlays">{overlays.map(header)}</div>
      )}
      {!quiet &&
        panes.map((r, i) => {
          const id = r.study.id;
          if (zoom ? zoom !== id : collapsed.includes(id)) return null;
          return (
            <div key={id} className="pane-heads" style={{ top: (tops[i + 1] ?? 0) + 3 }}>
              {header(r)}
            </div>
          );
        })}
      {dataWindow && (
        <section className="study-data">
          <div>
            <b>Data window</b>
            <button aria-label="Close data window" onClick={closeData}>
              <X />
            </button>
          </div>
          <time>{timestamp} IST</time>
          {focus &&
            (["open", "high", "low", "close"] as const).map((k) => (
              <span key={k}>
                <small>{k}</small>
                {money(focus[k])}
              </span>
            ))}
          {results.map((r) => (
            <div key={r.study.id}>
              <b>{name(r)}</b>
              {r.message ? <small>{r.message}</small> : values(r, true)}
            </div>
          ))}
        </section>
      )}
    </div>
  );
  return (
    <div className="graph with-studies">
      <div className="legend">
        <button className="advanced-chart-button" aria-expanded={advanced}
          onClick={() => {
            setAdvanced(!advanced);
            if (advanced) chartTools.start();
          }}>
          <PencilRuler /> Chart tools
        </button>
        <button
          title={quiet ? "Show legends" : "Collapse legends"}
          onClick={() => setQuiet(!quiet)}
        >
          {quiet ? <ChevronDown /> : <ChevronUp />}
        </button>
        {focus &&
          (["open", "high", "low", "close"] as const).map((k) => (
            <span key={k}>
              {k[0].toUpperCase()}
              {k === "open" && (points ? " (pts)" : " (₹)")}{" "}
              <strong className={focus.close >= focus.open ? "rise" : "fall"}>
                {money(focus[k])}
              </strong>
            </span>
          ))}
        {at >= 0 && <time>{timestamp}</time>}
        {indexVolume?.status && (
          <span title="Shares traded in the index constituents. Missing data is excluded from the chart.">
            {indexVolume.status}
          </span>
        )}
        {missing.map((r) => {
          const noVolume = r.message === "Volume unavailable" && !r.contract;
          const why =
            noVolume && active.kind === "INDEX"
              ? "This index has no directly traded volume. XTS provided no usable volume."
              : r.message;
          return (
            <button
              key={r.study.id}
              title={why + " · Settings"}
              className="study-note"
              onClick={() => onEdit(r.study.id)}
            >
              <Info />
              {noVolume
                ? r.study.kind + " unavailable"
                : (r.contract ?? studyName(r.study)) + " · " + r.message}
            </button>
          );
        })}
        {studies
          .filter((s) => s.hidden || collapsed.includes(s.id))
          .map((s) => (
            <button
              key={s.id}
              className="study-note"
              title={"Show " + studyName(s)}
              onClick={() => {
                collapse(collapsed.filter((id) => id !== s.id));
                if (s.hidden) replace({ ...s, hidden: false });
                setLarge(undefined);
              }}
            >
              <EyeOff />
              {studyName(s)}
            </button>
          ))}
        {zoom && (
          <button className="link" onClick={() => setLarge(undefined)}>
            Restore panes
          </button>
        )}
      </div>
      {advanced && (
        <ChartToolsPanel
          tools={chartTools}
          interval={interval}
          second={second}
          chooseSecond={setSecond}
          watchlist={benchmarks}
          bench={bench}
          chooseBench={setBench}
          results={results}
          alerts={alertRules}
          changeAlerts={changeAlertRules}
        />
      )}
      <ChartPanelGrid panels={[
        plot,
        ...(second ? [<ChartComparison
          key={second} active={active} interval={second} mainBars={bars} range={range} dark={dark}
        />] : []),
        ...(benchmark ? [<ChartComparison
          key={benchmark.key} active={active} benchmark={benchmark}
          interval={interval} mainBars={bars} range={range} dark={dark}
        />] : []),
      ]} />
    </div>
  );
}
