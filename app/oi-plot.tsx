import { useEffect, useRef, useState } from "react";
import { money } from "../lib/market";
import type { ChainRow, Leg } from "../lib/option-chain";

import {
  countIn,
  changePercent,
  formatCount,
  delta,
  type CountUnit,
  type DisplaySettings,
} from "../lib/display";

function ceiling(value: number) {
  if (!value) return 1;
  const step = 10 ** Math.floor(Math.log10(value)) / 2;
  return Math.ceil(value / step) * step;
}
function exact(value?: number) {
  return value == null ? "—" : value.toLocaleString("en-IN");
}
function markerIndex(rows: ChainRow[], price: number) {
  const right = rows.findIndex((row) => row.strike >= price);
  if (right < 0 || (right === 0 && price < rows[0].strike)) return;
  if (!right) return 0;
  const left = rows[right - 1].strike;
  return right - 1 + (price - left) / (rows[right].strike - left);
}
const sides = ["call", "put"] as const;
export function InterestPlot({
  rows: rawRows,
  display,
  unit,
  lotSize,
  inLots,
  index: isIndex,
  windowLabel,
  marker,
  pain,
  painLabel,
  atm,
  showPCR,
  loading,
  expiry,
  onPair,
  selectedTime,
}: {
  rows: ChainRow[];
  display: DisplaySettings;
  unit: CountUnit;
  lotSize?: number;
  inLots: boolean;
  index: boolean;
  windowLabel: string;
  marker?: number;
  pain?: number;
  painLabel: string;
  atm?: number;
  showPCR: boolean;
  loading: boolean;
  expiry: string;
  onPair?: (expiry: string, strike: number, time?: number) => void;
  selectedTime?: number;
}) {
  const { format, percentChange } = display;
  const changeUnit = percentChange ? "%" : unit;
  function displayed(leg: Leg) {
    return {
      oi: countIn(leg.oi, unit, lotSize, inLots),
      price: leg.price,
      change: percentChange
        ? changePercent(leg)
        : countIn(leg.change, unit, lotSize, inLots),
    };
  }
  const rows = rawRows.map((row) => ({
    ...row,
    call: displayed(row.call),
    put: displayed(row.put),
  }));
  const [focus, setFocus] = useState<number>();
  const [tooltip, setTooltip] = useState(false);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    if (pinned && !rawRows.some((row) => row.strike === focus)) {
      setPinned(false);
      setTooltip(false);
    }
  }, [rawRows, focus, pinned]);
  const [scroll, setScroll] = useState(0);
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(plot.current!);
    return () => observer.disconnect();
  }, []);
  const left = format === "Absolute" ? 98 : percentChange ? 76 : 62,
    right = showPCR ? 48 : 20;
  const width = Math.max(
      size.width,
      rows.length * (rows.length <= 21 ? 8 : 14) + left + right,
    ),
    height = Math.max(315, size.height - 10);
  const step = (width - left - right) / rows.length;
  const x = (i: number) => left + step * (i + 0.5);
  const bar = Math.min(24, (step - 2) * 0.39);
  const atmIndex = rows.findIndex((row) => row.strike === atm);
  const markerAt = marker != null ? markerIndex(rows, marker) : undefined;
  const markerX = markerAt == null ? undefined : x(markerAt);
  const showMarker =
    markerX != null &&
    markerX >= scroll + left &&
    markerX <= scroll + size.width - right;
  // Keep the title clear of the ATM label on narrow or scrolled charts.
  const compactTitle = showMarker && markerX - scroll < left + 140;
  const painIndex = rows.findIndex((row) => row.strike === pain);
  const painX = painIndex < 0 ? undefined : x(painIndex);
  const inView =
    painX != null &&
    painX >= scroll + left &&
    painX <= scroll + size.width - right;
  const painLeft =
    painX == null ? (pain ?? 0) < rows[0].strike : painX < scroll + left;
  const centerScreen = left + (size.width - left - right) / 2;
  const current =
    rows.find((r) => r.strike === focus) ??
    rows[atmIndex] ??
    rows[Math.floor(rows.length / 2)];
  const index = rows.indexOf(current);
  const raw = rawRows[index];
  const axis = (key: keyof Leg, n: number) =>
    key === "change" && percentChange
      ? Number(n.toPrecision(3)) + "%"
      : formatCount(n, format);
  const stride = Math.max(1, Math.ceil(56 / step));
  function showStrikeLabel(i: number) {
    // Prioritize ATM, then Max Pain, then evenly spaced ticks.
    if (i === atmIndex) return true;
    if (
      painIndex >= 0 &&
      (atmIndex < 0 || Math.abs(painIndex - atmIndex) >= stride)
    ) {
      if (i === painIndex) return true;
      if (Math.abs(i - painIndex) < stride) return false;
    }
    return (i - Math.max(0, atmIndex)) % stride === 0;
  }
  const area = height - 110;
  const panels: { key: keyof Leg; name: string; top: number; h: number }[] = [
    {
      key: "oi",
      name: (compactTitle ? "OI" : "Open interest") + " (" + unit + ")",
      top: 25,
      h: area * 0.48,
    },
    {
      key: "change",
      name: "Change in OI (" + changeUnit + ") · " + windowLabel,
      top: 55 + area * 0.48,
      h: area * 0.28,
    },
    {
      key: "price",
      name: "Option premium (₹)",
      top: 85 + area * 0.76,
      h: area * 0.24,
    },
  ];
  useEffect(() => {
    const node = plot.current!;
    node.scrollLeft =
      atmIndex < 0
        ? (width - size.width) / 2
        : left + step * (atmIndex + 0.5) - centerScreen;
  }, [width, size.width, step, atmIndex, centerScreen, left]);
  const maxRatio = ceiling(Math.max(...rows.map((row) => row.pcr ?? 0)));
  return (
    <>
      <div
        className="oi-plot-frame"
        onPointerLeave={() => {
          if (!pinned) setTooltip(false);
        }}
      >
        <div
          onScroll={(e) => setScroll(e.currentTarget.scrollLeft)}
          onBlur={(e) => {
            if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) {
              setPinned(false);
              setTooltip(false);
            }
          }}
          className="oi-plot"
          ref={plot}
          tabIndex={0}
          role="slider"
          aria-label="Inspect strike"
          aria-description={
            pain == null ? undefined : painLabel + " " + exact(pain)
          }
          aria-valuemin={rows[0].strike}
          aria-valuemax={rows.at(-1)!.strike}
          aria-valuenow={current.strike}
          aria-valuetext={
            exact(current.strike) +
            ", call OI " +
            exact(current.call.oi) +
            " " +
            unit +
            ", put OI " +
            exact(current.put.oi) +
            " " +
            unit
          }
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setPinned(false);
              setTooltip(false);
              e.stopPropagation();
              return;
            }
            const i = (
              {
                ArrowLeft: index - 1,
                ArrowDown: index - 1,
                ArrowRight: index + 1,
                ArrowUp: index + 1,
                Home: 0,
                End: rows.length - 1,
              } as Record<string, number>
            )[e.key];
            if (i == null) return;
            e.preventDefault();
            if (!rows[i]) return;
            setTooltip(true);
            setFocus(rows[i].strike);
            plot.current!.scrollLeft = x(i) - centerScreen;
          }}
        >
          <svg
            width={width}
            height={height}
            aria-hidden="true"
            onPointerMove={(e) => {
              if (e.pointerType === "mouse" && !pinned) {
                const i = Math.floor(
                  (e.clientX -
                    e.currentTarget.getBoundingClientRect().left -
                    left) /
                    step,
                );
                if (
                  rows[i] &&
                  x(i) - scroll >= left &&
                  x(i) - scroll <= size.width - right
                ) {
                  setFocus(rows[i].strike);
                  setTooltip(true);
                }
              }
            }}
            onClick={(e) => {
              const i = Math.floor(
                (e.clientX -
                  e.currentTarget.getBoundingClientRect().left -
                  left) /
                  step,
              );
              if (
                rows[i] &&
                x(i) - scroll >= left &&
                x(i) - scroll <= size.width - right
              ) {
                const pin = !pinned || focus !== rows[i].strike;
                setFocus(rows[i].strike);
                setPinned(pin);
                setTooltip(pin);
              }
            }}
          >
            <rect
              x={x(index) - step / 2}
              width={step}
              height={height - 24}
              fill="var(--wash)"
              opacity=".7"
            />
            {panels.map(({ key, name, top, h }) => {
              const values = rows
                .flatMap((row) => sides.map((side) => row[side][key]))
                .filter((v): v is number => v != null);
              const max = ceiling(Math.max(0, ...values.map(Math.abs)));
              const signed = key === "change";
              const base = top + (signed ? h / 2 : h);
              const scale = (base - top) / max;
              const ticks = signed
                ? [1, 0, -1]
                : key === "oi"
                  ? [1, 0.5, 0]
                  : [1, 0];
              return (
                <g key={key}>
                  {ticks.map((t) => (
                    <g key={t}>
                      <line
                        x1={left}
                        x2={width - right}
                        y1={base - t * max * scale}
                        y2={base - t * max * scale}
                        stroke={
                          t === 0 && signed ? "var(--soft)" : "var(--border)"
                        }
                      />
                    </g>
                  ))}
                  {!values.length && (
                    <text
                      textAnchor="middle"
                      x={scroll + centerScreen}
                      y={top + h * 0.38}
                    >
                      {signed && loading
                        ? "Loading history…"
                        : "No data for this time"}
                    </text>
                  )}
                  {rows.map((row, i) =>
                    sides.map((side, j) => {
                      const value = row[side][key];
                      if (value == null || !value) return null;
                      const pixels = Math.max(0.8, Math.abs(value) * scale);
                      return (
                        <rect
                          key={row.strike + side}
                          x={x(i) + (j ? 1 : -bar - 1)}
                          y={value > 0 ? base - pixels : base}
                          width={bar}
                          height={pixels}
                          rx={Math.min(2, pixels / 2)}
                          fill={j ? "var(--red)" : "var(--green)"}
                          opacity={index === i ? 1 : 0.85}
                        />
                      );
                    }),
                  )}
                  {key === "oi" && showPCR && (
                    <>
                      <path
                        className="oi-ratio"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        fill="none"
                        d={rows
                          .map((row, i) =>
                            row.pcr == null
                              ? ""
                              : (rows[i - 1]?.pcr == null ? "M" : "L") +
                                x(i) +
                                " " +
                                (base - (h * row.pcr) / maxRatio),
                          )
                          .join(" ")}
                      />
                      {rows.map(
                        (row, i) =>
                          row.pcr != null && (
                            <circle
                              className="oi-ratio"
                              key={row.strike}
                              fill="currentColor"
                              cx={x(i)}
                              cy={base - (h * row.pcr) / maxRatio}
                              r={2.3}
                            />
                          ),
                      )}
                    </>
                  )}
                  <g pointerEvents="none">
                    <rect
                      x={scroll}
                      y={top - 24}
                      width={left - 2}
                      height={h + 30}
                      fill="var(--bg)"
                    />
                    {showPCR && (
                      <rect
                        x={scroll + size.width - right + 1}
                        y={top - 24}
                        width={right}
                        height={h + 30}
                        fill="var(--bg)"
                      />
                    )}
                    <text
                      x={scroll + (key === "oi" && compactTitle ? 4 : left)}
                      y={top - 10}
                      className="oi-title"
                    >
                      {name}
                    </text>
                    {key === "oi" && showPCR && (
                      <text
                        x={scroll + size.width - 6}
                        y={top - 10}
                        textAnchor="end"
                        className="oi-ratio"
                      >
                        PCR
                      </text>
                    )}
                    {ticks.map((t) => (
                      <g key={t}>
                        {" "}
                        <text
                          textAnchor="end"
                          x={scroll + left - 8}
                          y={base - t * max * scale + 4}
                        >
                          {values.length ? axis(key, t * max) : ""}
                        </text>
                        {key === "oi" && showPCR && (
                          <text
                            className="oi-ratio"
                            x={scroll + size.width - right + 6}
                            y={base - t * h + 4}
                          >
                            {Number((maxRatio * t).toPrecision(3))}
                          </text>
                        )}
                      </g>
                    ))}
                  </g>
                </g>
              );
            })}
            {pain != null && (
              <g className="oi-pain-marker" pointerEvents="none">
                {inView ? (
                  <path
                    transform={`translate(${painX} 25)`}
                    d="M0 -6 L6 0 0 6 -6 0 Z"
                    stroke="var(--bg)"
                    fill="currentColor"
                  />
                ) : (
                  <text
                    x={scroll + (painLeft ? left + 4 : size.width - right - 4)}
                    y={40}
                    textAnchor={painLeft ? "start" : "end"}
                    fill="currentColor"
                    stroke="var(--bg)"
                    strokeWidth="4"
                    paintOrder="stroke"
                  >
                    {painLeft ? "← " : ""}
                    {painLabel} {exact(pain)}
                    {painLeft ? "" : " →"}
                  </text>
                )}
              </g>
            )}
            {showMarker && (
              <g pointerEvents="none">
                <text
                  x={markerX}
                  y={15}
                  textAnchor="middle"
                  className="oi-atm-label"
                >
                  ATM
                </text>
                <line
                  x1={markerX}
                  x2={markerX}
                  y1={inView && Math.abs(painX - markerX) < 7 ? 33 : 23}
                  y2={height - 24}
                  stroke="var(--accent)"
                  strokeWidth="1.6"
                  strokeDasharray="3 4"
                />
              </g>
            )}
            {rows.map(
              (row, i) =>
                showStrikeLabel(i) &&
                x(i) - scroll > 22 &&
                x(i) - scroll < size.width - 22 && (
                  <text
                    key={row.strike}
                    textAnchor="middle"
                    x={x(i)}
                    y={height - 6}
                    className={
                      i === atmIndex
                        ? "oi-atm-label"
                        : i === painIndex
                          ? "oi-pain-label"
                          : ""
                    }
                  >
                    {exact(row.strike)}
                  </text>
                ),
            )}
          </svg>
        </div>
        {tooltip && focus === raw.strike && (
          <div
            className="oi-tip"
            role="tooltip"
            style={
              x(index) - scroll > size.width / 2 ? { left: 6 } : { right: 6 }
            }
          >
            <header>
              <b>
                {exact(current.strike)} {current.strike === atm ? "· ATM" : ""}
                {current.strike === pain && " · " + painLabel}
              </b>
              {pinned ? (
                <button
                  aria-label="Unpin strike"
                  onClick={() => {
                    setPinned(false);
                    setTooltip(false);
                  }}
                >
                  Unpin
                </button>
              ) : (
                <small>Click to pin</small>
              )}
            </header>
            <table>
              <thead>
                <tr>
                  <th>
                    {!inLots && lotSize ? "Lot size " + exact(lotSize) : "OI"}
                  </th>
                  <th className="rise">Call</th>
                  <th className="fall">Put</th>
                </tr>
              </thead>
              <tbody>
                {(!inLots
                  ? (["Qty", "Lots"] as const)
                  : (["Lots"] as const)
                ).map((u) => (
                  <tr key={u}>
                    <th>OI ({u})</th>
                    {sides.map((side) => (
                      <td key={side}>
                        {formatCount(
                          countIn(raw[side].oi, u, lotSize, inLots),
                          format,
                          true,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th>Change ({unit})</th>
                  {sides.map((side) => (
                    <td key={side}>
                      {delta(
                        countIn(raw[side].change, unit, lotSize, inLots),
                        format,
                        false,
                        true,
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th>Change (%)</th>
                  {sides.map((side) => (
                    <td key={side}>
                      {delta(changePercent(raw[side]), format, true)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th>LTP (₹)</th>
                  {sides.map((side) => (
                    <td key={side}>
                      {raw[side].price != null ? money(raw[side].price) : "—"}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <footer>
              <span>Strike PCR {raw.pcr?.toFixed(2) ?? "—"}</span>
              {marker != null && (
                <span>
                  Distance {delta(raw.strike - marker, "Absolute")}{" "}
                  {isIndex ? "pts" : "₹"}
                </span>
              )}
            </footer>
          </div>
        )}
      </div>
      <div className="oi-readout">
        <div>
          <small>Strike ({isIndex ? "pts" : "₹"})</small>
          <b>{exact(current.strike)}</b>
          {onPair && (
            <button
              onClick={() => onPair(expiry, current.strike, selectedTime)}
              aria-label={`Open ${exact(current.strike)} straddle`}
              title={`Open ${exact(current.strike)} CE + PE at ${selectedTime ? new Date(selectedTime * 1000).toISOString().slice(11, 16) + " IST" : "latest"}`}
            >
              Open {exact(current.strike)} straddle
            </button>
          )}
          <small>PCR {current.pcr?.toFixed(2) ?? "—"}</small>
        </div>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>OI ({unit})</th>
              <th>Change ({changeUnit})</th>
              <th>LTP (₹)</th>
            </tr>
          </thead>
          <tbody>
            {sides.map((side) => {
              const leg = current[side];
              return (
                <tr key={side}>
                  <th className={"oi-" + side}>
                    {side === "call" ? "Call" : "Put"}
                  </th>
                  <td>{formatCount(leg.oi, format)}</td>
                  <td>{delta(leg.change, format, percentChange)}</td>
                  <td>{leg.price != null ? money(leg.price) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
