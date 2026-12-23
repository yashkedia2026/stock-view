import type { EventItem } from "./market-context";
import { bars, same, type Sample, type Layout } from "../lib/premium";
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
function value(r: Sample, k: string) {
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
    case "vwap":
    case "difference":
    case "synthetic":
    case "future":
    case "vix":
      return r[k];
  }
}
export function PremiumPlot({
  metric = "premium",
  events,
  rows,
  layout,
  hover,
  setHover,
  domain,
}: {
  metric?: Layout["panel"];
  events: EventItem[];
  rows: Sample[];
  layout: Layout;
  hover?: number;
  setHover: (t?: number) => void;
  domain: number[];
}) {
  const series = bars(rows, layout.interval);
  if (!series.length) return <p>No matching minutes for this session.</p>;
  const [left, right] = domain;
  const x = (t: number) => 50 + (864 * (t - left)) / Math.max(60, right - left);
  const scale = (vs: number[]) => {
    const min = Math.min(...vs),
      max = Math.max(...vs);
    return {
      min,
      max,
      y: (v: number) =>
        max === min ? 134 : 246 - (220 * (v - min)) / (max - min),
    };
  };
  const a = scale(rows.map((r) => r.premium)),
    b = scale(series.flatMap((s) => value(s.close, layout.overlay) ?? []));
  const r =
    hover === undefined
      ? rows.at(-1)
      : series.find((s) => hover >= s.start && hover <= s.close.time)?.close;
  return (
    <div>
      <svg
        viewBox="0 0 970 280"
        style={{ width: "100%", touchAction: "pan-y" }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setHover();
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setHover(
            left +
              60 *
                Math.round(
                  ((((e.clientX - rect.left) * 970) / rect.width - 50) *
                    (right - left)) /
                    864 /
                    60,
                ),
          );
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <path d={`M50 ${26 + 220 * f}h864`} stroke="var(--border)" />
            <text x="0" y={30 + 220 * f}>
              {+(a.max - (a.max - a.min) * f).toFixed(2)}
            </text>
            <text x={50 + 864 * f} textAnchor="middle" y="272">
              {clock(left + (right - left) * f)}
            </text>
          </g>
        ))}
        {Number.isFinite(b.min) && (
          <g fill="var(--accent)">
            <text x="920" y="30">
              {+b.max.toFixed(2)}
            </text>
            <text x="920" y="248">
              {+b.min.toFixed(2)}
            </text>
          </g>
        )}
        {series.map(({ close: s, high, low, open, breakBefore }, i) => {
          const prev = series[i - 1]?.close,
            t = x(s.time),
            y = a.y(s.premium),
            v = value(s, layout.overlay),
            u = prev && value(prev, layout.overlay);
          return (
            <g key={s.time}>
              {prev && !same(s, prev) && (
                <g>
                  <path
                    stroke="var(--muted)"
                    strokeDasharray="3 4"
                    d={`M${t} 24v222`}
                  />
                  <text x={t} y="16">
                    {s.call}
                  </text>
                </g>
              )}
              {layout.candles ? (
                <g stroke={s.premium >= open ? "var(--green)" : "var(--red)"}>
                  <line x1={t} x2={t} y1={a.y(high)} y2={a.y(low)} />
                  <line
                    strokeWidth="3"
                    x1={t}
                    x2={t}
                    y1={a.y(open)}
                    y2={y + 0.1}
                  />
                </g>
              ) : (
                <g stroke="var(--green)">
                  <circle cx={t} cy={y} r="1" />
                  {!breakBefore && (
                    <line
                      x1={x(prev.time)}
                      y1={a.y(prev.premium)}
                      x2={t}
                      y2={y}
                      strokeWidth="2"
                    />
                  )}
                </g>
              )}
              {!breakBefore && v != null && u != null && (
                <line
                  stroke="var(--accent)"
                  x1={x(prev.time)}
                  y1={b.y(u)}
                  x2={t}
                  y2={b.y(v)}
                />
              )}
            </g>
          );
        })}
        {events.map((e) => {
          const time = Date.parse(e.date) / 1000 + 19800;
          return time >= left && time <= right ? (
            <g key={e.id}>
              <title>
                {e.title} · {e.source} · {e.date} local
              </title>
              <path
                d={`M${x(time)} 20v226`}
                stroke="var(--red)"
                strokeDasharray="2 4"
              />
              <circle cx={x(time)} cy="20" r="5" fill="var(--red)" />
            </g>
          ) : null;
        })}
        {hover != null && (
          <path d={`M${x(hover)} 20v230`} stroke="var(--ink)" />
        )}
      </svg>
      <p>
        {r
          ? metric !== "premium"
            ? `${clock(r.time)} IST · ${fmt(r.premium)} ${metric === "oi" ? "qty" : "pts"}`
            : `${clock(r.time)} IST · ${r.call} CE ${fmt(r.ce.price)} + ${r.put} PE ${fmt(r.pe.price)} = ${fmt(r.premium)} pts`
          : "No matched close"}{" "}
        {r && layout.overlay !== "none" && (
          <span>
            {" "}
            · {overlays[layout.overlay as keyof typeof overlays]}{" "}
            {fmt(value(r, layout.overlay))}
          </span>
        )}
      </p>
    </div>
  );
}
