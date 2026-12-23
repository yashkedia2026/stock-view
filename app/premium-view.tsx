import { useEffect, useState } from "react";
import { market } from "../lib/account";
import {
  derivativesFor,
  nowIST,
  startDay,
  type Instrument,
  type Quote,
} from "../lib/market";
import type { Expiry } from "../lib/option-chain";
import {
  eligible,
  atm,
  same,
  movement,
  type Layout,
  type Sample,
} from "../lib/premium";
import { clock, fmt, overlays, PremiumPlot } from "./premium-plot";
import { dateOf, usePremium } from "./use-premium";
import MarketContext, { type EventItem } from "./market-context";
import "./premium.css";

type Props = {
  user: string;
  time?: number;
  setTime: (t?: number) => void;
  active: Instrument;
  pair?: Layout;
  setPair: (pair: Layout) => void;
  pick: (i: Instrument) => void;
  layouts: Record<string, Layout>;
  save: (next: Record<string, Layout>) => void;
  notify: (id: string, message: string, t: number) => void;
};
function shared() {
  const q = new URLSearchParams(location.search);
  const symbol = q.get("symbol"),
    expiry = q.get("expiry"),
    overlay = q.get("overlay") || "none";
  if (!symbol || !expiry || !Object.hasOwn(overlays, overlay)) return;
  const panel = q.get("panel");
  return {
    symbol,
    expiry,
    overlay,
    panel: (panel === "spot" || panel === "oi"
      ? panel
      : "premium") as Layout["panel"],
    secondInterval: [1, 5, 15].includes(Number(q.get("secondInterval")))
      ? Number(q.get("secondInterval"))
      : undefined,
    syntheticATM: q.get("syntheticATM") === "true",
    compare: q.get("compare") || "",
    call: Number(q.get("call")),
    put: Number(q.get("put")),
    follow: q.get("follow") === "true",
    candles: q.get("candles") === "true",
    interval: [5, 15].includes(Number(q.get("interval")))
      ? Number(q.get("interval"))
      : 1,
  };
}
export default function PremiumView(props: Props) {
  const { active, pair, pick, setPair } = props;
  const [events, setEvents] = useState<EventItem[]>([]);
  const [indices, indexList] = useState<Instrument[]>([]);
  const [dates, setDates] = useState<Expiry[]>();
  const [failed, fail] = useState(false);
  const [price, setPrice] = useState<number>();
  const [attempt, retry] = useState(0);
  const today = dateOf(nowIST());
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    fail(false);
    market<Instrument[]>("indices", {}, signal)
      .then((list) => {
        if (signal.aborted) return;
        indexList(list);
        const config = shared(),
          target =
            list.find((i) => i.symbol === config?.symbol) ??
            (active.symbol === config?.symbol ? active : undefined);
        if (config && !target) fail(true);
        if (config && target) {
          history.replaceState(null, "", "/straddle");
          setPair(config);
          if (target.key !== active.key) pick(target);
        }
      })
      .catch(() => {});
    market<Expiry[]>(
      "chain",
      {
        key: active.key,
        symbol: active.symbol,
        segment: derivativesFor(active.segment),
      },
      signal,
    )
      .then(async (chains) => {
        if (signal.aborted) return;
        setDates(chains);
        const id = chains[0]?.spot ?? chains[0]?.future;
        if (!id) setPrice(0);
        if (id) {
          const quotes = await market<Record<string, Quote>>(
            "quotes",
            { ids: id },
            signal,
          );
          if (!signal.aborted) setPrice(quotes[id]?.price ?? 0);
        }
      })
      .catch(() => {
        if (!signal.aborted) {
          fail(true);
          setPrice(0);
        }
      });
    return () => controller.abort();
  }, [active.key, attempt, today]);
  const chain = pair ? dates?.find((d) => d.date === pair.expiry) : dates?.[0];
  const strikes = chain && eligible(chain);
  const strike =
    chain && price
      ? atm(chain, price)?.strike
      : strikes?.[Math.floor(strikes.length / 2)]?.strike;
  function reset(expiry: string) {
    const next = dates?.find((d) => d.date === expiry);
    if (!next) return;
    const available = eligible(next);
    const k = (
      price ? atm(next, price) : available[Math.floor(available.length / 2)]
    )?.strike;
    if (k)
      setPair({
        symbol: active.symbol,
        expiry,
        call: k,
        put: k,
        interval: 1,
        follow: false,
        overlay: "spot",
        candles: false,
        compare: "",
      });
  }
  const layout =
    pair ??
    (chain && strike
      ? {
          symbol: active.symbol,
          expiry: chain.date,
          call: strike,
          put: strike,
          interval: 1,
          follow: false,
          overlay: "spot",
          candles: false,
          compare: "",
        }
      : undefined);
  return (
    <section className="premium">
      <header>
        <strong>{active.symbol}</strong>
        {indices
          .filter((i) => ["NIFTY", "BANKNIFTY"].includes(i.symbol))
          .map((i) => (
            <button key={i.key} onClick={() => pick(i)}>
              {i.symbol}
            </button>
          ))}
        <select
          aria-label="Expiry"
          value={chain?.date ?? ""}
          onChange={(e) => reset(e.target.value)}
        >
          <option disabled value="">
            Choose expiry
          </option>
          {dates?.map((d) => (
            <option key={d.date} value={d.date}>
              {d.date} ·{" "}
              {(Date.parse(d.date) / 1000 - startDay(nowIST())) / 86400} DTE
            </option>
          ))}
        </select>
        {failed && (
          <button onClick={() => retry((n) => n + 1)}>
            Feed unavailable · Retry
          </button>
        )}
      </header>
      {!dates || (dates.length > 0 && !pair && price == null) ? (
        <p>{failed ? "No contracts loaded." : "Loading contracts…"}</p>
      ) : !chain || !layout ? (
        <p>
          {dates.length
            ? "Pair unavailable or expired. Select a listed expiry."
            : "No listed options. Select another underlying."}
        </p>
      ) : (
        <Session
          {...props}
          events={events}
          key={chain.date}
          layout={layout}
          dates={dates}
          chain={chain}
          vix={
            indices.find((i) => i.symbol.replaceAll(" ", "") === "INDIAVIX")
              ?.key
          }
        />
      )}
      <MarketContext
        user={props.user}
        onEvents={setEvents}
        segment={active.segment}
      />
    </section>
  );
}
function Session({
  events,
  time,
  setTime,
  layout,
  chain,
  dates,
  vix,
  setPair,
  active,
  save,
  layouts,
  notify,
}: Props & {
  events: EventItem[];
  layout: Layout;
  chain: Expiry;
  dates: Expiry[];
  vix?: string;
}) {
  const today = dateOf(nowIST());
  const [day, setDay] = useState(today),
    [compareDay, setCompareDay] = useState("");
  const [cursor, seek] = useState<number | undefined>(
      time && dateOf(time) === today ? time : undefined,
    ),
    [speed, setSpeed] = useState(1),
    [playing, play] = useState(false);
  useEffect(() => {
    setTime(day === today ? cursor : undefined);
  }, [cursor, day, today, setTime]);
  const [otherHover, setOtherHover] = useState<number>();
  const [hover, setHover] = useState<number>(),
    [zoom, setZoom] = useState(0),
    [synced, sync] = useState(true);
  const [name, setName] = useState(""),
    [status, message] = useState("");
  const [strangle, split] = useState(layout.call !== layout.put);
  useEffect(() => {
    if (!time && layout.symbol === active.symbol) setPair(layout);
  }, [layout.expiry]);
  const change = (patch: Partial<Layout>) => setPair({ ...layout, ...patch });
  const series = usePremium(chain, layout, day, active.segment, vix);
  const second = dates.find((d) => d.date === layout.compare);
  const compare = usePremium(
    second ?? (compareDay ? chain : undefined),
    layout,
    compareDay || day,
    active.segment,
    vix,
  );
  const all = series.rows,
    first = all[0],
    latest = all.at(-1);
  const rows = cursor === undefined ? all : all.filter((r) => r.time <= cursor);
  const last = rows.at(-1);
  useEffect(() => {
    if (!playing || !first || !latest) return;
    const timer = setInterval(() => {
      seek((t) => Math.min(latest.time, (t ?? first.time) + 60));
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [playing, speed, first?.time, latest?.time]);
  useEffect(() => {
    if (cursor === latest?.time) play(false);
  }, [cursor, latest?.time]);
  const available = eligible(chain);
  function select(side: "call" | "put") {
    return (
      <select
        aria-label={side + " strike"}
        disabled={layout.follow}
        value={layout[side]}
        onChange={(e) => {
          const strike = +e.target.value;
          change(strangle ? { [side]: strike } : { call: strike, put: strike });
        }}
      >
        {available.map((s) => (
          <option key={s.strike} value={s.strike}>
            {s.strike} {side === "call" ? "CE" : "PE"}
          </option>
        ))}
      </select>
    );
  }
  const start = rows.findLastIndex((r) => last && !same(last, r)) + 1,
    run = rows.slice(start),
    base = run[0];
  const points = run.map((r) => r.premium);
  const domain =
    first && latest
      ? [
          Math.max(first.time, zoom ? (cursor ?? latest.time) - zoom * 60 : 0),
          cursor ?? latest.time,
        ]
      : [0, 0];
  const delta = compareDay
    ? (Date.parse(compareDay) - Date.parse(day)) / 1000
    : 0;
  const current = cursor ?? latest?.time;
  const parallel = compare.rows.filter(
    (r) => current === undefined || r.time <= current + delta,
  );
  const metric = layout.panel ?? "premium";
  const extra = metric !== "premium" && !second && !compareDay;
  const secondary = extra ? rows : parallel;
  const secondRows =
    metric === "premium"
      ? secondary
      : secondary.flatMap((r) => {
          const v = r[metric];
          return v == null ? [] : [{ ...r, premium: v }];
        });
  const aligned = parallel.find(
    (r) => current != null && r.time === current + delta,
  );
  const common = rows.find((r) =>
    parallel.some((other) => other.time === r.time + delta),
  );
  const baseline =
    common && parallel.find((r) => r.time === common.time + delta);
  const valid = layout.follow
    ? !!chain.spot
    : available.some((s) => s.strike === layout.call) &&
      available.some((s) => s.strike === layout.put);
  return (
    <>
      <header>
        <select
          aria-label="Strategy"
          value={
            layout.follow
              ? "Follow ATM"
              : strangle
                ? "Strangle"
                : "Fixed strike"
          }
          onChange={(e) => {
            split(e.target.value === "Strangle");
            change({
              follow: e.target.value === "Follow ATM",
              put: e.target.value === "Strangle" ? layout.put : layout.call,
            });
          }}
        >
          <option>Fixed strike</option>
          <option>Strangle</option>
          <option disabled={!chain.spot}>Follow ATM</option>
        </select>
        {select("call")}
        {strangle && select("put")}
        {layout.follow && (
          <button
            aria-pressed={!!layout.syntheticATM}
            title="Use the spot ATM strike plus its same-minute CE minus PE as the strike reference"
            onClick={() => change({ syntheticATM: !layout.syntheticATM })}
          >
            {layout.syntheticATM ? "Synthetic ATM" : "Spot ATM"}
          </button>
        )}
        {layout.follow && last && (
          <button
            onClick={() =>
              change({ follow: false, call: last.call, put: last.put })
            }
          >
            Pin {last.call}
          </button>
        )}
        {[1, 5, 15].map((interval) => (
          <button
            key={interval}
            aria-pressed={layout.interval === interval}
            onClick={() => change({ interval })}
          >
            {interval}m
          </button>
        ))}
        <button onClick={() => change({ candles: !layout.candles })}>
          {layout.candles ? "Sampled candles" : "Line"}
        </button>
        <select
          aria-label="Right scale"
          value={layout.overlay}
          onChange={(e) => change({ overlay: e.target.value })}
        >
          {Object.entries(overlays).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Zoom"
          value={zoom}
          onChange={(e) => setZoom(+e.target.value)}
        >
          {[0, 30, 60, 120].map((n) => (
            <option value={n} key={n}>
              {n ? n + " min" : "Session"}
            </option>
          ))}
        </select>
      </header>
      {!valid ? (
        <p>Contract unavailable. Choose a listed strike or expiry.</p>
      ) : series.failed ? (
        <button onClick={series.retry}>History unavailable · Retry</button>
      ) : series.loading ? (
        <p>Matching closes…</p>
      ) : last && base ? (
        <article>
          <strong>{fmt(last.premium)} pts</strong> · {clock(last.time)} IST ·{" "}
          {last.call} CE {fmt(last.ce.price)} + {last.put} PE{" "}
          {fmt(last.pe.price)} · OI {fmt(last.oi)} qty
          {chain.lotSize && (
            <>
              {" "}
              · ₹{fmt(last.premium * chain.lotSize)}/lot · OI{" "}
              {fmt(last.oi == null ? undefined : last.oi / chain.lotSize)} lots
            </>
          )}
          <p>
            From {clock(base.time)} · Open {fmt(base.premium)} · Sampled H{" "}
            {fmt(Math.max(...points))} L {fmt(Math.min(...points))} · Δ{" "}
            {fmt(last.premium - base.premium)} pts (
            {fmt(100 * (last.premium / base.premium - 1))}%) · CE{" "}
            {fmt(last.ce.price - base.ce.price)} · PE{" "}
            {fmt(last.pe.price - base.pe.price)} · Decay{" "}
            {fmt(base.premium - last.premium)} pts
          </p>
        </article>
      ) : null}
      <div className="premium-grid">
        <article>
          <b>
            {chain.date} · {day}
          </b>
          <PremiumPlot
            {...{ layout, hover, setHover, domain, events }}
            rows={rows.filter((r) => r.time >= domain[0])}
          />
        </article>
        {(second || compareDay || extra) && (
          <article>
            <b>
              {metric === "spot"
                ? "Spot · "
                : metric === "oi"
                  ? "Combined OI · "
                  : "Premium · "}
              {second?.date ?? chain.date} · {compareDay || day}
            </b>
            <PremiumPlot
              metric={metric}
              events={events}
              layout={{
                ...layout,
                interval: layout.secondInterval ?? layout.interval,
                overlay: metric === "premium" ? layout.overlay : "none",
                candles: metric === "premium" && layout.candles,
              }}
              hover={
                synced && hover != null
                  ? hover + delta
                  : synced
                    ? undefined
                    : otherHover
              }
              setHover={(t) =>
                synced
                  ? setHover(t == null ? undefined : t - delta)
                  : setOtherHover(t)
              }
              rows={secondRows.filter(
                (r) => !synced || r.time >= domain[0] + delta,
              )}
              domain={
                synced && first
                  ? domain.map((t) => t + delta)
                  : [secondRows[0]?.time ?? 0, secondRows.at(-1)?.time ?? 0]
              }
            />
          </article>
        )}
      </div>
      {(second || compareDay) && (
        <p>
          Coverage · {rows.length} / {parallel.length} matched minutes across
          sessions.{" "}
          {common &&
          baseline &&
          aligned &&
          last &&
          current === last.time &&
          !layout.follow
            ? `Decay from ${clock(common.time)} to ${clock(last.time)} IST · ${fmt(common.premium - last.premium)} vs ${fmt(baseline.premium - aligned.premium)} pts · ${(Date.parse(chain.date) - Date.parse(day)) / 86400000} vs ${(Date.parse(second?.date ?? chain.date) - Date.parse(compareDay || day)) / 86400000} DTE`
            : "Fixed pairs and matching times required for decay comparison."}
        </p>
      )}
      <small>
        Completed minute closes · gaps exclude unmatched legs · sampled OHLC ·
        refresh 60s in session.{" "}
        {layout.overlay.toLowerCase().includes("vwap") &&
          "VWAP uses minute closes weighted by reported volume, summed across legs for combined VWAP."}
        {layout.overlay === "synthetic" &&
          "Same strike + CE − PE, excluding financing."}
        {layout.overlay === "future" &&
          "Future expiry " + (chain.futureExpiry ?? "unavailable")}
      </small>
      <header>
        <label>
          Session{" "}
          <input
            type="date"
            max={today}
            value={day}
            onChange={(e) => {
              if (e.target.value) {
                play(false);
                seek(undefined);
                setDay(e.target.value);
              }
            }}
          />
        </label>
        {first && latest && (
          <>
            <button
              onClick={() => {
                if (!playing && (!cursor || cursor >= latest.time))
                  seek(first.time);
                play(!playing);
              }}
            >
              {playing ? "Pause" : "Play"}
            </button>
            <select
              aria-label="Replay speed"
              value={speed}
              onChange={(e) => setSpeed(+e.target.value)}
            >
              {[1, 2, 5, 10].map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
            </select>
            <input
              type="range"
              aria-label="Replay minute"
              min={first.time}
              max={latest.time}
              step="60"
              value={current}
              onChange={(e) => seek(+e.target.value)}
            />
            {clock(current!)}
            {[-1, 1].map((n) => (
              <button
                key={n}
                onClick={() => {
                  play(false);
                  seek(
                    Math.min(
                      latest.time,
                      Math.max(first.time, current! + 60 * n),
                    ),
                  );
                }}
              >
                {n < 0 ? "−1m" : "+1m"}
              </button>
            ))}
            <button
              onClick={() => {
                play(false);
                seek(undefined);
              }}
            >
              Latest
            </button>
          </>
        )}
      </header>
      <header>
        Compare
        <select
          aria-label="Second panel"
          value={metric}
          onChange={(e) => change({ panel: e.target.value as Layout["panel"] })}
        >
          <option value="premium">Premium by expiry or date</option>
          <option value="spot">Spot price</option>
          <option value="oi">Combined OI</option>
        </select>
        <select
          aria-label="Second timeframe"
          value={layout.secondInterval ?? 0}
          onChange={(e) =>
            change({ secondInterval: +e.target.value || undefined })
          }
        >
          <option value="0">Sync interval</option>
          {[1, 5, 15].map((n) => (
            <option key={n} value={n}>
              {n}m
            </option>
          ))}
        </select>
        <select
          aria-label="Compare expiry"
          value={layout.compare}
          onChange={(e) => change({ compare: e.target.value })}
        >
          <option value="">Same expiry</option>
          {dates
            .filter((d) => d.date !== chain.date)
            .map((d) => (
              <option key={d.date}>{d.date}</option>
            ))}
        </select>
        <input
          aria-label="Comparison date"
          type="date"
          max={today}
          value={compareDay}
          onChange={(e) => setCompareDay(e.target.value)}
        />
        <label>
          <input
            type="checkbox"
            checked={synced}
            onChange={() => sync(!synced)}
          />{" "}
          Sync cursor & zoom
        </label>
      </header>
      <header>
        <input
          placeholder="Layout name"
          maxLength={45}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          disabled={!name.trim()}
          onClick={() => {
            save({ ...layouts, [name.trim()]: layout });
            setName("");
          }}
        >
          Save layout
        </button>
        <select
          value=""
          aria-label="Saved layouts"
          onChange={(e) => {
            const next = layouts[e.target.value];
            if (next) {
              split(next.call !== next.put);
              setPair(next);
            }
          }}
        >
          <option value="">Saved pairs</option>
          {Object.entries(layouts)
            .filter(([, l]) => l.symbol === active.symbol)
            .map(([k]) => (
              <option key={k}>{k}</option>
            ))}
        </select>
        <button
          onClick={async () => {
            try {
              const {
                symbol,
                expiry,
                call,
                put,
                interval,
                follow,
                candles,
                overlay,
                compare,
                panel = "premium",
                secondInterval = 0,
                syntheticATM = false,
              } = layout;
              const q = new URLSearchParams(
                Object.entries({
                  symbol,
                  expiry,
                  call,
                  put,
                  interval,
                  follow,
                  candles,
                  overlay,
                  compare,
                  panel,
                  secondInterval,
                  syntheticATM,
                }).map(([k, v]) => [k, String(v)]),
              );
              await navigator.clipboard.writeText(
                location.origin + "/straddle?" + q,
              );
              message("Link copied");
            } catch {
              message("Clipboard unavailable");
            }
          }}
        >
          Copy link
        </button>
        {status}
      </header>
      <Scanner
        key={JSON.stringify([day, layout.call, layout.put, layout.follow])}
        rows={rows}
        layout={layout}
        notify={notify}
        live={day === today && cursor === undefined}
        open={(r) => {
          play(false);
          seek(r.time);
          change({ call: r.call, put: r.put, follow: false });
        }}
      />
    </>
  );
}
function Scanner({
  rows,
  layout,
  live,
  notify,
  open,
}: {
  rows: Sample[];
  layout: Layout;
  live: boolean;
  notify: Props["notify"];
  open: (r: Sample) => void;
}) {
  const [windowSize, windowChange] = useState(5),
    [threshold, setThreshold] = useState(2),
    [direction, direct] = useState("Both"),
    [metric, measure] = useState("Move %"),
    [armed, arm] = useState(false),
    [repeat, rearm] = useState(true);
  const [above, setAbove] = useState(true);
  const events = rows.flatMap((r, i) => {
    const m = movement(
      rows.slice(Math.max(0, i - windowSize), i + 1),
      windowSize,
    );
    if (!m) return [];
    const oi =
      m.start.oi != null && m.end.oi != null
        ? m.end.oi - m.start.oi
        : undefined;
    const value =
      metric === "Move %"
        ? m.percent
        : metric === "OI change"
          ? oi
          : metric === "Premium"
            ? r.premium
            : metric === "CE spike"
              ? m.ce
              : m.pe;
    if (value == null) return [];
    const hit =
      metric === "Premium"
        ? above
          ? value >= threshold
          : value <= threshold
        : Math.abs(value) >= threshold &&
          (direction === "Both" ||
            (direction === "Expansion" ? value > 0 : value < 0));
    return [{ ...m, oi, hit }];
  });
  const last = events.at(-1),
    prev = events.at(-2);
  const label = layout.symbol + " " + layout.expiry;
  useEffect(() => {
    if (
      !armed ||
      !live ||
      !last?.hit ||
      prev?.hit ||
      !prev ||
      last.end.time !== prev.end.time + 60 ||
      last.end.time !== rows.at(-1)?.time ||
      nowIST() - last.end.time > 150 ||
      document.hidden
    )
      return;
    notify(
      [
        label,
        last.end.call,
        last.end.put,
        metric,
        threshold,
        windowSize,
        direction,
        above,
      ].join("/"),
      `${label} · ${last.end.call} CE / ${last.end.put} PE · ${metric} · ${fmt(last.end.premium)} pts (${fmt(last.percent)}%)`,
      last.end.time,
    );
    if (!repeat) arm(false);
  }, [
    armed,
    live,
    last,
    prev,
    metric,
    threshold,
    label,
    windowSize,
    direction,
    above,
    repeat,
    notify,
    rows,
  ]);
  const hits = events.filter((m) => m.hit).reverse();
  return (
    <article>
      <strong>Pair scanner</strong>
      <header>
        <select
          value={metric}
          aria-label="Signal"
          onChange={(e) => measure(e.target.value)}
        >
          {["Move %", "OI change", "Premium", "CE spike", "PE spike"].map(
            (m) => (
              <option key={m}>{m}</option>
            ),
          )}
        </select>
        {metric === "Premium" ? (
          <button onClick={() => setAbove(!above)}>
            {above ? "Above" : "Below"}
          </button>
        ) : (
          <select
            aria-label="Direction"
            value={direction}
            onChange={(e) => direct(e.target.value)}
          >
            <option>Both</option>
            <option>Expansion</option>
            <option>Contraction</option>
          </select>
        )}
        <input
          aria-label="Threshold"
          type="number"
          min="0"
          step="any"
          value={threshold}
          onChange={(e) => setThreshold(Math.max(0, +e.target.value))}
        />
        {metric === "Move %" ? "%" : metric === "OI change" ? "qty" : "pts"}{" "}
        over
        <input
          aria-label="Window minutes"
          list="windows"
          type="number"
          min="1"
          max="375"
          value={windowSize}
          onChange={(e) =>
            windowChange(
              Math.max(1, Math.min(375, Math.floor(+e.target.value))),
            )
          }
        />{" "}
        min
        <datalist id="windows">
          {[1, 3, 5, 15, 30].map((w) => (
            <option key={w}>{w}</option>
          ))}
        </datalist>
        <button
          disabled={!live}
          aria-pressed={armed}
          onClick={() => arm(!armed)}
        >
          {armed ? "Disarm" : "Arm alert"}
        </button>
        <label>
          <input
            type="checkbox"
            checked={repeat}
            onChange={() => rearm(!repeat)}
          />{" "}
          Re-arm
        </label>{" "}
        · Foreground only
      </header>
      <small>
        {hits.length} matching minutes · newest first · paired closes only
      </small>
      <div className="hits">
        {hits.map(({ start, end, percent, delta, ce, pe, oi }) => (
          <button key={end.time} onClick={() => open(end)}>
            {clock(end.time)} IST · {label} · {end.call} CE / {end.put} PE ·{" "}
            {fmt(start.premium)} → {fmt(end.premium)} · Δ {fmt(delta)} (
            {fmt(percent)}%) · CE {fmt(ce)} PE {fmt(pe)} · OI Δ {fmt(oi)} qty
          </button>
        ))}
      </div>
    </article>
  );
}
