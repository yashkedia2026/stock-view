"use client";

import { useEffect, useRef, useState } from "react";
import { crossedLevel, relativeVolume, type ChartAlert } from "../lib/chart-tools";
import type { Result } from "../lib/indicators";
import { intervals, money, type Bar, type Instrument, type Interval } from "../lib/market";
import { drawingKinds, type useChartTools } from "./use-chart-tools";

type Notify = (id: string, message: string, time: number) => void;
export const noChartAlerts: readonly ChartAlert[] = [];

export function useChartAlerts(
  rules: readonly ChartAlert[],
  instrument: Instrument,
  interval: Interval,
  bars: Bar[],
  volumeBars: Bar[] | undefined,
  results: Result[],
  notify?: Notify,
) {
  const observed = useRef(new Map<string, number>());
  useEffect(() => {
    if (!notify || document.hidden || bars.length < 3) return;
    const index = bars.length - 2;
    const time = bars[index].time;
    let volumes: number[] | undefined;
    for (const rule of rules) {
      if (rule.interval !== interval) continue;
      const previousTime = observed.current.get(rule.id);
      if (previousTime === undefined) {
        observed.current.set(rule.id, time);
        continue;
      }
      if (time <= previousTime) continue;
      let values: number[];
      let label: string;
      if (rule.source === "price") {
        values = [bars[index - 1].close, bars[index].close];
        label = "Close";
      } else if (rule.source === "relative-volume") {
        if (!volumeBars?.length) continue;
        volumes ??= relativeVolume(volumeBars.slice(Math.max(0, index - 21), index + 1)
          .map((bar) => instrument.kind !== "INDEX" && bar.volume === 0
            ? { ...bar, volume: NaN }
            : bar));
        values = volumes.slice(-2);
        label = "Relative volume";
      } else {
        const trace = results.find((item) => item.study.id === rule.studyId)
          ?.traces.find(({ name }) => name === rule.trace);
        if (!trace) continue;
        values = [trace.values[index - 1], trace.values[index]];
        label = trace.name;
      }
      if (!values.every(Number.isFinite)) continue;
      observed.current.set(rule.id, time);
      if (crossedLevel(values[0], values[1], rule.level, rule.direction))
        notify(rule.id, `${instrument.symbol} ${interval} · ${label} crossed ${rule.level} (${money(values[1])})`, time);
    }
  }, [rules, instrument.symbol, instrument.kind, interval, bars, volumeBars, results, notify]);
}

export function ChartToolsPanel({
  tools,
  interval,
  second,
  chooseSecond,
  watchlist,
  bench,
  chooseBench,
  results,
  alerts,
  changeAlerts,
}: {
  tools: ReturnType<typeof useChartTools>;
  interval: Interval;
  second?: Interval;
  chooseSecond: (value?: Interval) => void;
  watchlist: Instrument[];
  bench: string;
  chooseBench: (value: string) => void;
  results: Result[];
  alerts: readonly ChartAlert[];
  changeAlerts?: (value: ChartAlert[]) => void;
}) {
  const [source, setSource] = useState("price");
  const [level, setLevel] = useState("");
  const [direction, setDirection] = useState<ChartAlert["direction"]>("above");
  const traces = results.flatMap((item) => item.traces.map(({ name }) => ({
    studyId: item.study.id, name, label: `${item.study.kind} · ${name}`,
  })));
  const selectedTrace = traces.find((t) => JSON.stringify([t.studyId, t.name]) === source);
  const { chosen, profile, mode, tool, draft } = tools;
  function addAlert(event: React.FormEvent) {
    event.preventDefault();
    if (!level.trim() || !Number.isFinite(Number(level))) return;
    if (!selectedTrace && source !== "price" && source !== "relative-volume") return;
    const rule: ChartAlert = {
      id: crypto.randomUUID(), level: Number(level), direction, interval,
      source: selectedTrace ? "study" : source === "relative-volume" ? source : "price",
      studyId: selectedTrace?.studyId, trace: selectedTrace?.name,
    };
    changeAlerts?.([...alerts, rule]);
    setLevel("");
  }
  const pickPrompt = tool === "Note" && !tools.note.trim()
    ? "Enter note text, then select a candle."
    : tool === "Horizontal level" || tool === "Note" ? "Select a point on the chart."
      : draft ? "Select the second point." : "Select the first point.";
  return (
    <div className="chart-tools" aria-label="Advanced chart tools">
      <div className="chart-tool-group">
        <label>
          Volume Profile{" "}
          <select value={mode} onChange={(event) => tools.chooseMode(event.target.value as typeof mode)}>
            <option value="off">Off</option>
            <option value="visible">Visible range</option>
            <option value="fixed">Fixed range</option>
          </select>
        </label>
        {mode === "fixed" && <button onClick={() => tools.start("profile")}>Pick range</button>}
        {mode !== "off" && (
          <output title="The feed supplies candle OHLC and total volume. Each candle's volume is spread uniformly over its low-to-high range.">
            {profile
              ? `Estimated · POC ${money(profile.poc)} · 70% area ${money(profile.valueLow)}–${money(profile.valueHigh)} · ${tools.profileSource}${profile.missing ? ` · ${profile.missing} candles without volume` : ""}`
              : mode === "fixed" && tool === "profile" ? "Select two candles" :
                tools.indexStatus || "No usable volume in range"}
          </output>
        )}
      </div>
      <div className="chart-tool-group">
        <select aria-label="Add drawing" value={tool && tool !== "profile" ? tool : ""}
          onChange={(event) => {
            tools.select("");
            tools.start(drawingKinds.find((kind) => kind === event.target.value));
          }}>
          <option value="">Draw…</option>
          {drawingKinds.map((kind) => <option key={kind}>{kind}</option>)}
        </select>
        {(tool === "Note" || chosen?.kind === "Note") && (
          <input aria-label="Note text" placeholder="Note text" maxLength={120}
            value={tools.note} onChange={(event) => tools.setNote(event.target.value)} />
        )}
        {chosen?.kind === "Note" && <button onClick={tools.saveNote} disabled={!tools.note.trim()}>Save note</button>}
        {tool && <button onClick={() => tools.start()}>Cancel</button>}
        {tool && <output role="status">{pickPrompt}</output>}
        <DrawingSelection tools={tools} />
      </div>
      <div className="chart-tool-group">
        <label>
          Compare timeframe{" "}
          <select value={second ?? ""} onChange={(event) => chooseSecond((event.target.value || undefined) as Interval | undefined)}>
            <option value="">Off</option>
            {(Object.keys(intervals) as Interval[]).filter((value) => value !== interval)
              .map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>
          Benchmark{" "}
          <select value={bench} onChange={(event) => chooseBench(event.target.value)}>
            <option value="">Off</option>
            {watchlist.map((item) => <option key={item.key} value={item.key}>{item.symbol} · {item.name}</option>)}
          </select>
        </label>
      </div>
      {changeAlerts && <>
        <form className="chart-tool-group" onSubmit={addAlert}>
          <label>
            Alert on{" "}
            <select value={source} onChange={(event) => setSource(event.target.value)}>
              <option value="price">Candle close</option>
              <option value="relative-volume">Relative volume (20 bars)</option>
              {traces.map((trace) => {
                const value = JSON.stringify([trace.studyId, trace.name]);
                return <option key={value} value={value}>{trace.label}</option>;
              })}
            </select>
          </label>
          <select aria-label="Crossing direction" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}>
            <option value="above">Crosses above</option>
            <option value="below">Crosses below</option>
            <option value="either">Crosses either way</option>
          </select>
          <input required type="number" step="any" aria-label="Alert level" value={level} onChange={(event) => setLevel(event.target.value)} />
          <button>Add alert</button>
          <small>Monitored on this timeframe while the chart is open and visible.</small>
        </form>
        {alerts.filter((alert) => alert.interval === interval).map((alert) => (
          <button key={alert.id} title="Remove alert" onClick={() => changeAlerts(alerts.filter(({ id }) => id !== alert.id))}>
            {alert.trace ?? (alert.source === "relative-volume" ? "Relative volume" : "Close")}
            {" "}{alert.direction} {alert.level} ×
          </button>
        ))}
      </>}
    </div>
  );
}

function DrawingSelection({ tools }: { tools: ReturnType<typeof useChartTools> }) {
  if (!tools.drawings.length) return null;
  return (
    <>
      <select aria-label="Select saved drawing" value={tools.chosen?.id ?? ""} onChange={(event) => tools.select(event.target.value)}>
        <option value="">Select drawing…</option>
        {tools.drawings.map((drawing, index) =>
          <option key={drawing.id} value={drawing.id}>{index + 1}. {drawing.text ?? drawing.kind}</option>,
        )}
      </select>
      {tools.chosen && (
        <>
          <button onClick={tools.remove}>Delete drawing</button>
          <small>Drag a selected drawing's anchors to move it.</small>
        </>
      )}
    </>
  );
}
