import {
  HistogramSeries,
  LineSeries,
  LineType,
  type IChartApi,
  type UTCTimestamp,
  type ISeriesPrimitive,
  type IPrimitivePaneRenderer,
  type Time,
} from "lightweight-charts";
import { money, type Bar } from "../lib/market";
import type { Result, Trace, Study } from "../lib/indicators";

function points(trace: Trace, bars: Bar[]) {
  const breaks = new Set(trace.breaks);
  return trace.values.flatMap((value, i) => {
    if (!Number.isFinite(value)) return [];
    const gap =
      trace.name === "Vol MA" && i > 0 && !Number.isFinite(trace.values[i - 1]);
    const color = gap || breaks.has(i) ? "transparent" : trace.colors?.[i];
    return [
      {
        time: bars[i].time as UTCTimestamp,
        value,
        ...(color ? { color } : {}),
      },
    ];
  });
}

function decoration(
  chart: IChartApi,
  study: Study,
  coordinate: (v: number) => number | null,
  latest: () => { trace: Trace; bars: Bar[] },
): ISeriesPrimitive<Time> {
  const view = { zOrder: () => "bottom" as const, renderer: () => renderer };
  const renderer: IPrimitivePaneRenderer = {
    draw(target) {
      target.useMediaCoordinateSpace(({ context: c, mediaSize: { width } }) => {
        const { trace, bars } = latest();
        c.save();
        if (study.kind === "RSI" && study.fill !== false) {
          const top = coordinate(study.upper ?? 70),
            bottom = coordinate(study.lower ?? 30);
          if (top != null && bottom != null) {
            c.fillStyle = study.color + "19";
            c.fillRect(0, top, width, bottom - top);
          }
        }
        if (trace.level) {
          const value = trace.values.at(-1)!;
          const y = Number.isFinite(value) ? coordinate(value) : null;
          const x = chart
            .timeScale()
            .timeToCoordinate(bars.at(-1)!.time as UTCTimestamp);
          if (y != null && x != null) {
            c.fillStyle = c.strokeStyle = trace.color;
            if (study.extend !== false) {
              c.lineWidth = study.width;
              c.setLineDash(
                study.lineStyle === 1
                  ? [1, 3]
                  : study.lineStyle === 2
                    ? [4, 4]
                    : [],
              );
              c.beginPath();
              c.moveTo(x, y);
              c.lineTo(width, y);
              c.stroke();
            }
            if (study.labels && study.left) {
              c.font = "500 11px Inter Variable, sans-serif";
              c.fillText(trace.name + " " + money(value), 5, y - 4);
            }
          }
        }
        c.restore();
      });
    },
  };
  return { paneViews: () => [view] };
}

export function chartStudies(chart: IChartApi) {
  let signature = "";
  const ids = new Map<object, string>();
  const bindings: {
    remove: () => void;
    write: (trace: Trace, bars: Bar[]) => void;
  }[] = [];
  function render(
    results: Result[],
    bars: Bar[],
    format: (n: number) => string,
  ) {
    const next = JSON.stringify(
      results.map((r) => [
        r.study,
        r.pane,
        r.contract,
        r.traces.map((t) => [t.name, t.steps]),
      ]),
    );
    const changed = signature !== next;
    if (changed) {
      chart.panes().forEach((p) => {
        if (!p.visible()) p.setVisible(true);
      });
      while (bindings.length) bindings.pop()!.remove();
      ids.clear();
      let pane = 0;
      for (const { study, pane: separate, traces, contract } of results) {
        if (!traces.length) continue;
        const index = separate ? ++pane : 0;
        const volume = study.kind === "Volume";
        const rsi = study.kind === "RSI";
        for (const [i, trace] of traces.entries()) {
          const options = {
            priceLineVisible: false,
            lastValueVisible:
              study.labels && (trace.level ? !study.left : separate),
            title: trace.level && !study.left ? trace.name : "",
            color: trace.color,
            ...(volume
              ? {
                  priceScaleId: separate ? "right" : "volume",
                  priceFormat: contract
                    ? { type: "volume" as const }
                    : {
                        type: "custom" as const,
                        minMove: 1,
                        formatter: format,
                      },
                }
              : {}),
            ...(rsi
              ? {
                  autoscaleInfoProvider: () => ({
                    priceRange: { minValue: 0, maxValue: 100 },
                  }),
                }
              : trace.level && !study.autoscale
                ? { autoscaleInfoProvider: () => null }
                : {}),
          };
          const series = trace.histogram
            ? chart.addSeries(HistogramSeries, options, index)
            : chart.addSeries(
                LineSeries,
                {
                  ...options,
                  lineWidth: study.width,
                  lineStyle: study.lineStyle ?? 0,
                  lineType: trace.steps ? LineType.WithSteps : LineType.Simple,
                  crosshairMarkerVisible: !trace.level,
                },
                index,
              );
          ids.set(series, study.id);
          if (separate)
            series.priceScale().applyOptions({
              scaleMargins: {
                top: rsi ? 0.12 : 0.23,
                bottom: volume ? 0 : 0.07,
              },
            });
          else if (volume)
            series
              .priceScale()
              .applyOptions({ scaleMargins: { top: 0.81, bottom: 0 } });
          const guides =
            i === 0 && study.kind === "MACD" ? [0] : (trace.guides ?? []);
          for (const price of guides)
            series.createPriceLine({
              price,
              color: "#8694aa99",
              lineWidth: 1,
              lineStyle: 2,
              axisLabelVisible: false,
            });
          let current = { trace, bars };
          if (trace.level || (rsi && !i))
            series.attachPrimitive(
              decoration(
                chart,
                study,
                (v) => series.priceToCoordinate(v),
                () => current,
              ),
            );
          bindings.push({
            remove: () => chart.removeSeries(series),
            write: (t, b) => {
              current = { trace: t, bars: b };
              if (
                volume &&
                options.lastValueVisible &&
                Number.isFinite(t.values.at(-1)) !==
                  series.options().lastValueVisible
              )
                series.applyOptions({
                  lastValueVisible: Number.isFinite(t.values.at(-1)),
                });
              series.setData(points(t, b));
            },
          });
        }
      }
      signature = next;
    }
    let i = 0;
    for (const r of results)
      for (const t of r.traces) bindings[i++].write(t, bars);
    return changed;
  }
  return { render, ids };
}
