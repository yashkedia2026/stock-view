"use client";

import type { ReactNode } from "react";
import type { IChartApi, ISeriesApi, SeriesType, Time } from "lightweight-charts";
import "./chart-tools.css";

export function ChartPanelGrid({ panels, label = "Chart layout" }: {
  panels: readonly ReactNode[];
  label?: string;
}) {
  return (
    <div className="chart-panel-grid" data-count={panels.length} role="group" aria-label={label}>
      {panels.map((panel, index) => <div className="chart-panel" key={index}>{panel}</div>)}
    </div>
  );
}

type PanelChart = { chart: IChartApi; series: ISeriesApi<SeriesType> };
export function syncChartPanels(
  panels: readonly PanelChart[],
  { crosshair, range }: { crosshair: boolean; range: boolean },
) {
  let syncing = false;
  const disconnect = panels.map((source) => {
    const others = panels.filter((panel) => panel !== source);
    const move = (event: { time?: Time }) => {
      if (syncing) return;
      syncing = true;
      try {
        for (const target of others) {
          const index = event.time === undefined
            ? null : target.chart.timeScale().timeToIndex(event.time, true);
          const point = index === null ? null : target.series.dataByIndex(Number(index));
          const price = point && ("close" in point ? point.close : "value" in point ? point.value : null);
          const times = target.series.data();
          if (point && typeof price === "number" && typeof event.time === "number" &&
            event.time >= Number(times[0]?.time) &&
            event.time <= Number(times.at(-1)?.time)) {
            target.chart.setCrosshairPosition(price, point.time, target.series);
          } else {
            target.chart.clearCrosshairPosition();
          }
        }
      } finally {
        syncing = false;
      }
    };
    const zoom = (next: { from: Time; to: Time } | null) => {
      if (syncing || !next) return;
      syncing = true;
      try {
        for (const { chart } of others) {
          const scale = chart.timeScale();
          const current = scale.getVisibleRange();
          if (!current || (current.from === next.from && current.to === next.to)) continue;
          scale.setVisibleRange(next);
        }
      } finally {
        syncing = false;
      }
    };
    if (crosshair) source.chart.subscribeCrosshairMove(move);
    if (range) source.chart.timeScale().subscribeVisibleTimeRangeChange(zoom);
    return () => {
      if (crosshair) source.chart.unsubscribeCrosshairMove(move);
      if (range) source.chart.timeScale().unsubscribeVisibleTimeRangeChange(zoom);
    };
  });
  return () => disconnect.forEach((stop) => stop());
}
