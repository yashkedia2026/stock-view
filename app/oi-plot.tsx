import { useEffect, useRef, useState } from "react";
import { money } from "../lib/market";
import type { ChainRow, Leg } from "../lib/option-chain";

export function shortNumber(value?: number) {
  if (value == null) return "—";
  const n = Math.abs(value);
  const [scale, suffix] =
    n >= 1e7
      ? ([1e7, "Cr"] as const)
      : n >= 1e5
        ? ([1e5, "L"] as const)
        : n >= 1000
          ? ([1000, "K"] as const)
          : ([1, ""] as const);
  return Number((value / scale).toFixed(2)) + suffix;
}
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
  rows,
  marker,
  atm,
  showPCR,
  loading,
}: {
  rows: ChainRow[];
  marker?: number;
  atm?: number;
  showPCR: boolean;
  loading: boolean;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [focus, setFocus] = useState<number>();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(plot.current!);
    return () => observer.disconnect();
  }, []);
  const left = 56,
    right = showPCR ? 48 : 20;
  const width = Math.max(size.width, rows.length * 14 + left + right),
    height = Math.max(315, size.height - 10);
  const step = (width - left - right) / rows.length;
  const x = (i: number) => left + step * (i + 0.5);
  const bar = Math.min(24, step * 0.35);
  const atmIndex = rows.findIndex((row) => row.strike === atm);
  const markerAt = marker != null ? markerIndex(rows, marker) : undefined;
  const current =
    rows.find((r) => r.strike === focus) ??
    rows[atmIndex] ??
    rows[Math.floor(rows.length / 2)];
  const index = rows.indexOf(current);
  const stride = Math.max(1, Math.ceil(56 / step));
  const area = height - 110;
  const panels: { key: keyof Leg; name: string; top: number; h: number }[] = [
    { key: "oi", name: "Open interest", top: 25, h: area * 0.48 },
    {
      key: "change",
      name: "Change in OI",
      top: 55 + area * 0.48,
      h: area * 0.28,
    },
    {
      key: "price",
      name: "Option price · ₹",
      top: 85 + area * 0.76,
      h: area * 0.24,
    },
  ];
  useEffect(() => {
    const node = plot.current!;
    node.scrollLeft =
      atmIndex < 0
        ? (width - size.width) / 2
        : left + step * (atmIndex + 0.5) - size.width / 2;
  }, [width, size.width, step, atmIndex]);
  const maxRatio = ceiling(Math.max(...rows.map((row) => row.pcr ?? 0)));
  return (
    <>
      <div
        className="oi-plot"
        ref={plot}
        tabIndex={0}
        role="slider"
        aria-label="Inspect strike"
        aria-valuemin={rows[0].strike}
        aria-valuemax={rows.at(-1)!.strike}
        aria-valuenow={current.strike}
        aria-valuetext={
          exact(current.strike) +
          ", call OI " +
          exact(current.call.oi) +
          ", put OI " +
          exact(current.put.oi)
        }
        onKeyDown={(e) => {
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
          setFocus(rows[i].strike);
          plot.current!.scrollLeft = x(i) - size.width / 2;
        }}
      >
        <svg
          width={width}
          height={height}
          aria-hidden="true"
          onPointerMove={(e) => {
            if (e.pointerType === "mouse") {
              const i = Math.floor(
                (e.clientX -
                  e.currentTarget.getBoundingClientRect().left -
                  left) /
                  step,
              );
              if (rows[i]) setFocus(rows[i].strike);
            }
          }}
          onClick={(e) => {
            const i = Math.floor(
              (e.clientX -
                e.currentTarget.getBoundingClientRect().left -
                left) /
                step,
            );
            if (rows[i]) setFocus(rows[i].strike);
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
                <text x={left} y={top - 10} className="oi-title">
                  {name}
                </text>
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
                    <text
                      textAnchor="end"
                      x={left - 8}
                      y={base - t * max * scale + 4}
                    >
                      {values.length ? shortNumber(t * max) : ""}
                    </text>
                    {key === "oi" && showPCR && (
                      <text
                        className="oi-ratio"
                        x={width - right + 6}
                        y={base - t * h + 4}
                      >
                        {shortNumber(maxRatio * t)}
                      </text>
                    )}
                  </g>
                ))}
                {!values.length && (
                  <text textAnchor="middle" x={width / 2} y={top + h * 0.38}>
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
                    <text
                      x={width - right}
                      y={top - 10}
                      textAnchor="end"
                      className="oi-ratio"
                    >
                      PCR
                    </text>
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
              </g>
            );
          })}
          {markerAt != null && (
            <line
              x1={x(markerAt)}
              x2={x(markerAt)}
              y1={23}
              y2={height - 24}
              stroke="var(--accent)"
              strokeWidth="1.6"
              strokeDasharray="3 4"
            />
          )}
          {rows.map(
            (row, i) =>
              (i - Math.max(0, atmIndex)) % stride === 0 && (
                <text
                  key={row.strike}
                  textAnchor="middle"
                  x={x(i)}
                  y={height - 6}
                  className={i === atmIndex ? "oi-atm-label" : ""}
                >
                  {exact(row.strike)}
                </text>
              ),
          )}
        </svg>
      </div>
      <div className="oi-readout">
        <div>
          <small>Strike</small>
          <b>{exact(current.strike)}</b>
          <small>PCR {current.pcr?.toFixed(2) ?? "—"}</small>
        </div>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>OI</th>
              <th>OI change</th>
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
                  <td>{exact(leg.oi)}</td>
                  <td>
                    {(leg.change ?? 0) > 0 ? "+" : ""}
                    {exact(leg.change)}
                  </td>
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
