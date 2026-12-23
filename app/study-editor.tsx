import { useRef, useEffect, useState } from "react";
import {
  catalogue,
  maxLevels,
  needsDaily,
  study,
  type Study,
} from "../lib/indicators";
import { intervals, type Interval } from "../lib/market";
import type { Bar } from "../lib/market";

export function Editor({
  item,
  back,
  save,
  preview,
  canUseFutures,
  index,
  bars,
}: {
  item: Study;
  back: () => void;
  save: (s: Study) => void;
  preview: (s?: Study) => void;
  canUseFutures: boolean;
  index: boolean;
  bars: Bar[];
}) {
  const form = useRef<HTMLFormElement>(null);
  const [draft, set] = useState(item);
  const [manual, setManual] = useState(item.start != null);
  const [tab, select] = useState("Inputs");
  const { kind } = draft;
  const patch = (changes: Partial<Study>) => set({ ...draft, ...changes });
  const level = catalogue[kind][1] === "Levels";
  const priceSource = [
    "EMA",
    "SMA",
    "MACD",
    "BB",
    "RSI",
    "WMA",
    "HMA",
    "ROC",
    "CCI",
    "Stochastic",
    "StochRSI",
    "WilliamsR",
    "Donchian",
    "Keltner",
    "Ichimoku",
  ].includes(kind);
  const error =
    kind === "MACD" && draft.length >= draft.slow
      ? "Fast length must be less than slow length."
      : kind === "Fib" &&
          manual &&
          (!draft.start || !draft.end || draft.start === draft.end)
        ? "Enter two different prices."
        : "";
  useEffect(() => {
    if (!error && form.current?.checkValidity()) preview(draft);
  }, [draft, error, preview]);
  useEffect(() => () => preview(undefined), [preview]);
  function field(
    key:
      | "length"
      | "factor"
      | "signal"
      | "slow"
      | "start"
      | "end"
      | "upper"
      | "lower"
      | "smoothLength"
      | "history"
      | "opacity",
    label: string,
    max = 500,
    min = 1,
    step = 1,
    fallback?: number,
  ) {
    const value = draft[key] ?? fallback;
    return (
      <label>
        {label}
        <input
          name={key}
          type="number"
          required
          min={min}
          max={max}
          step={step}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) =>
            patch({
              [key]: e.target.value === "" ? NaN : e.target.valueAsNumber,
            })
          }
        />
      </label>
    );
  }
  function choose(
    key: keyof Study,
    label: string,
    values: (string | number)[],
    fallback?: string | number,
  ) {
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={String(draft[key] ?? fallback ?? values[0])}
          onChange={(e) => {
            const value = values[e.target.selectedIndex];
            if (key === "pivotType")
              patch({
                pivotType: value as Study["pivotType"],
                levels: Math.min(
                  draft.levels,
                  maxLevels(value as Study["pivotType"]),
                ),
              });
            else patch({ [key]: value });
          }}
        >
          {values.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function toggle(
    label: string,
    checked: boolean,
    change: (v: boolean) => void,
  ) {
    return (
      <label className="check" key={label}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => change(e.target.checked)}
        />
        {label}
      </label>
    );
  }
  function color(name: string, initial: string, primary = false) {
    return (
      <label className="study-swatch">
        <input
          type="color"
          aria-label={name + " colour"}
          value={primary ? draft.color : (draft.colors?.[name] ?? initial)}
          onChange={(e) =>
            patch(
              primary
                ? { color: e.target.value }
                : { colors: { ...draft.colors, [name]: e.target.value } },
            )
          }
        />
        {name}
      </label>
    );
  }
  const plots: Record<string, string[]> = {
    Pivots: [
      "P",
      ...Array.from({ length: draft.levels }, (_, i) => [
        "R" + (i + 1),
        "S" + (i + 1),
      ]).flat(),
    ],
    Previous: ["PDH", "PDL", "PDC"],
    CPR: ["TC", "P", "BC"],
    ORB: ["ORH", "ORL"],
    BB: ["Basis", "Upper", "Lower"],
    Volume: ["Volume", "Vol MA"],
    AnchoredVWAP: ["Anchored VWAP", "Upper", "Lower"],
    MACD: ["MACD", "Signal", "Histogram"],
    Stochastic: ["%K", "%D"],
    StochRSI: ["Stoch RSI", "Signal"],
    Donchian: ["Upper", "Middle", "Lower"],
    Keltner: ["Upper", "Middle", "Lower"],
    Ichimoku: ["Tenkan", "Kijun", "Senkou A", "Senkou B", "Chikou"],
    Fib: ["0%", "23.6%", "38.2%", "50%", "61.8%", "78.6%", "100%"],
  };
  const disabled = draft.disabled ?? [],
    excluded = draft.excluded ?? [];
  return (
    <form
      ref={form}
      className="study-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!error) save(draft);
      }}
    >
      <h3>{catalogue[kind][0]}</h3>
      <div className="study-tabs">
        {["Inputs", "Style", "Visibility"].map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) select(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Inputs" ? (
        <>
          <div className="study-fields">
            {kind === "ORB"
              ? choose("length", "Opening minutes", [5, 15, 30])
              : !needsDaily(kind) &&
                !["VWAP", "AnchoredVWAP", "SAR", "OBV"].includes(kind) &&
                field(
                  "length",
                  kind === "MACD"
                    ? "Fast length"
                    : kind === "Volume"
                      ? "Average length"
                      : kind === "Fib"
                        ? "Lookback bars"
                        : kind === "Supertrend"
                          ? "ATR length"
                          : kind === "Stochastic" || kind === "StochRSI"
                            ? "Lookback length"
                            : "Length",
                )}
            {priceSource &&
              choose("source", "Price source", [
                "close",
                "open",
                "high",
                "low",
                "hlc3",
              ])}
            {kind === "MACD" && (
              <>
                {field("slow", "Slow length")}
                {field("signal", "Signal length")}
              </>
            )}
            {(kind === "Stochastic" || kind === "StochRSI") &&
              field("slow", "Signal smoothing", 100)}
            {kind === "Ichimoku" &&
              field("slow", "Base length and displacement", 250)}
            {kind === "SAR" &&
              field("factor", "Acceleration step", 0.2, 0.001, 0.001)}
            {kind === "AnchoredVWAP" &&
              field("factor", "Band deviations", 10, 0.01, 0.01)}
            {kind === "Keltner" &&
              field("factor", "ATR multiplier", 50, 0.01, 0.01)}
            {kind === "AnchoredVWAP" && (
              <label>
                Anchor candle
                <select
                  aria-label="Anchor candle"
                  value={String(draft.start ?? bars[0]?.time ?? "")}
                  onChange={(e) => patch({ start: Number(e.target.value) })}
                  disabled={!bars.length}
                >
                  {!bars.length && (
                    <option value="">Candles unavailable</option>
                  )}
                  {bars.map((bar) => (
                    <option key={bar.time} value={bar.time}>
                      {new Date(bar.time * 1000).toLocaleString("en-IN", {
                        timeZone: "UTC",
                      })}{" "}
                      · {bar.close}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === "RSI" && (
              <>
                {choose("smoothing", "Smoothing", ["Off", "SMA", "EMA"])}
                {draft.smoothing &&
                  draft.smoothing !== "Off" &&
                  field("smoothLength", "Smoothing length", 500, 1, 1, 14)}
                {field("lower", "Lower level", 49, 0, 1, 30)}
                {field("upper", "Upper level", 100, 51, 1, 70)}
              </>
            )}
            {(kind === "BB" || kind === "Supertrend") &&
              field(
                "factor",
                kind === "BB" ? "Standard deviations" : "Multiplier",
                50,
                0.01,
                0.01,
              )}
            {(priceSource || ["ATR", "ADX", "Supertrend"].includes(kind)) &&
              choose("resolution", "Timeframe", [
                "Chart",
                "Daily",
                "Weekly",
                "Monthly",
              ])}
            {kind === "Pivots" && (
              <>
                {choose("pivotType", "Method", [
                  "Traditional",
                  "Classic",
                  "Fibonacci",
                  "Camarilla",
                ])}
                {choose("timeframe", "Pivot period", [
                  "Auto",
                  "Daily",
                  "Weekly",
                  "Monthly",
                  "Yearly",
                ])}
                {choose(
                  "levels",
                  "Level pairs",
                  [1, 2, 3, 4, 5].slice(0, maxLevels(draft.pivotType)),
                )}
              </>
            )}
            {needsDaily(kind) && field("history", "Periods to show", 100)}
            {kind === "Fib" && (
              <>
                {toggle("Manual prices", manual, (v) => {
                  setManual(v);
                  if (!v)
                    patch({
                      start: undefined,
                      end: undefined,
                      instrument: undefined,
                    });
                })}
                {toggle("Reverse", !!draft.reverse, (v) =>
                  patch({ reverse: v }),
                )}
                {manual && (
                  <>
                    {field("start", "Start price", 1e10, 0.0001, 0.0001)}
                    {field("end", "End price", 1e10, 0.0001, 0.0001)}
                  </>
                )}
              </>
            )}
            {kind === "Volume" && (
              <>
                {!(canUseFutures && draft.futures) &&
                  toggle("Overlay on price", !!draft.overlay, (v) =>
                    patch({ overlay: v }),
                  )}
                {canUseFutures &&
                  toggle("Near-month futures", !!draft.futures, (v) =>
                    patch({ futures: v }),
                  )}
              </>
            )}
          </div>
          {kind === "Volume" && index && (
            <small>
              {canUseFutures
                ? "StockView sums shares traded across all index members. Intraday bars use completed minutes. Past sessions use NSE index volume. Near-month futures show the separate contract’s quantity."
                : "Spot indices have no directly traded volume. StockView shows XTS volume when available."}
            </small>
          )}
          {kind === "Pivots" && (
            <small>
              Auto uses daily levels through 15m, weekly on 30m and 1h, monthly
              on 1D and yearly above 1D. Set periods to 1 for current levels
              only.
            </small>
          )}
          {kind === "VWAP" && (
            <small>
              Typical price weighted by volume. Resets each session.
              {index &&
                canUseFutures &&
                " Uses constituent shares for completed intervals. Gaps pause VWAP until complete data is available."}
            </small>
          )}
          {kind === "ORB" && (
            <small>
              Uses completed one-minute candles from the session open.
            </small>
          )}
          {kind === "Fib" && (
            <small>
              Automatic levels follow the lookback high and low. Manual prices
              apply to this instrument only.
            </small>
          )}
          {draft.resolution && draft.resolution !== "Chart" && (
            <small>Higher timeframes use the last completed period.</small>
          )}
        </>
      ) : tab === "Style" ? (
        <>
          <div className="study-fields">
            {color(
              kind === "Volume" ? "Average" : "Primary",
              draft.color,
              true,
            )}
            {choose("width", "Line width (px)", [1, 2, 3, 4])}
            <label>
              Line style
              <select
                value={draft.lineStyle ?? 0}
                onChange={(e) =>
                  patch({
                    lineStyle: Number(e.target.value) as Study["lineStyle"],
                  })
                }
              >
                {["Solid", "Dotted", "Dashed"].map((label, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {level ? (
              <label>
                Price labels
                <select
                  value={
                    !draft.labels ? "Hidden" : draft.left ? "Left" : "Right"
                  }
                  onChange={(e) =>
                    patch({
                      labels: e.target.value !== "Hidden",
                      left: e.target.value === "Left",
                    })
                  }
                >
                  <option>Right</option>
                  <option>Left</option>
                  <option>Hidden</option>
                </select>
              </label>
            ) : (
              toggle("Scale values", draft.labels, (v) => patch({ labels: v }))
            )}
            {level && (
              <>
                {toggle("Extend right", draft.extend !== false, (v) =>
                  patch({ extend: v }),
                )}
                {toggle("Include in scale", !!draft.autoscale, (v) =>
                  patch({ autoscale: v }),
                )}
              </>
            )}
            {kind === "MACD" && color("Signal", "#e99a36")}
            {["Stochastic", "StochRSI"].includes(kind) &&
              color("Signal", "#e99a36")}
            {kind === "Volume" && (
              <>
                {color("Up", "#18b994")}
                {color("Down", "#eb6076")}
                {field("opacity", "Bar opacity (%)", 100, 1, 1, 70)}
              </>
            )}
            {kind === "RSI" && (
              <>
                {toggle("Shade range", draft.fill !== false, (v) =>
                  patch({ fill: v }),
                )}
                {color("Average", "#e7b533")}
              </>
            )}
          </div>
          {plots[kind] && (
            <div className="study-fields study-checks">
              {plots[kind].map((name) =>
                toggle(name, !disabled.includes(name), (v) =>
                  patch({
                    disabled: v
                      ? disabled.filter((n) => n !== name)
                      : [...disabled, name],
                  }),
                ),
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <small>Show this indicator on the selected candle intervals.</small>
          <div className="study-fields study-checks">
            {(Object.keys(intervals) as Interval[]).map((i) =>
              toggle(i, !excluded.includes(i), (v) =>
                patch({
                  excluded: v
                    ? excluded.filter((t) => t !== i)
                    : [...excluded, i],
                }),
              ),
            )}
          </div>
        </>
      )}
      {error && <small role="alert">{error}</small>}
      <div className="study-footer">
        <button
          type="button"
          className="link"
          onClick={() => {
            set(study(kind, item.id));
            setManual(false);
          }}
        >
          Reset defaults
        </button>
        <div className="spacer" />
        <button type="button" onClick={back}>
          Cancel
        </button>
        <button className="primary" disabled={!!error}>
          Apply settings
        </button>
      </div>
    </form>
  );
}
