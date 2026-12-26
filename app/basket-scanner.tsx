import { useEffect, useRef, useState } from "react";
import { Plus, Radar, Pencil, X, Trash2, Play, Pause } from "lucide-react";
import { market } from "../lib/account";
import {
  derivativesFor,
  nowIST,
  exchangeOf,
  expired,
  money,
  signed,
  tradingHours,
  type Instrument,
  type Quote,
} from "../lib/market";
import type { Expiry, History } from "../lib/option-chain";
import {
  eligible,
  fixedATM,
  join,
  movement,
  recentMovement,
  type Layout,
  type Sample,
} from "../lib/premium";
import {
  clockLabel,
  premiumTone,
  shortDate,
  toggleMember,
  type Basket,
  type Perspective,
} from "../lib/trading-workspace";
import { loadSynthetic } from "./atm-reference";
import { Finder } from "./ui";

type Reading = {
  instrument: Instrument;
  layout?: Layout;
  rows: Sample[];
  error?: string;
};
type Match = NonNullable<ReturnType<typeof movement>>;
type Hit = {
  instrument: Instrument;
  layout: Layout;
  move: Match;
  window: number;
};
type Props = {
  visible: boolean;
  baskets: Basket[];
  save: (b: Basket[]) => void;
  open: (i: Instrument, l: Layout, t: number) => void;
  notify: (id: string, message: string, time: number) => void;
  perspective: Perspective;
};
const dateOf = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const idOf = (hit: Hit) =>
  [
    hit.instrument.key,
    hit.layout.expiry,
    hit.layout.call,
    hit.window,
    hit.move.end.time,
  ].join("/");
type Bound = { chain: Expiry; layout: Layout };
async function read(
  instrument: Instrument,
  bound: Map<string, Bound>,
  signal: AbortSignal,
): Promise<Reading> {
  const date = dateOf(nowIST()),
    key = instrument.key;
  let selected = bound.get(key);
  if (expired(instrument)) return { instrument, rows: [], error: "Expired" };
  if (!selected) {
    const dates = await market<Expiry[]>(
      "chain",
      {
        key,
        symbol: instrument.symbol,
        segment: derivativesFor(instrument.segment),
      },
      signal,
    );
    const chain = dates.find((d) => d.date >= date && eligible(d).length);
    const id = chain?.spot ?? chain?.future;
    if (!chain || !id)
      return { instrument, rows: [], error: "No paired contracts" };
    const quotes = await market<Record<string, Quote>>(
      "quotes",
      { ids: id },
      signal,
    );
    const q = quotes[id];
    if (
      !q?.updated ||
      dateOf(q.updated) !== date ||
      nowIST() - q.updated < -15 ||
      (tradingHours(instrument.segment) && nowIST() - q.updated > 150)
    )
      return { instrument, rows: [], error: "Waiting for reference" };
    const synthetic = await loadSynthetic(chain, q, instrument.segment, signal);
    const layout = fixedATM(chain, synthetic, instrument.symbol);
    if (!layout)
      return { instrument, rows: [], error: "Synthetic future unavailable" };
    selected = { chain, layout: { ...layout, instrumentKey: key } };
    signal.throwIfAborted();
    bound.set(key, selected);
  }
  const { chain, layout } = selected;
  const strike = chain.strikes.find((s) => s.strike === layout.call)!;
  const data = await market<History>(
    "oi-history",
    { ids: [strike.CE, strike.PE].join(","), date },
    signal,
  );
  return {
    instrument,
    layout,
    rows: join(chain, layout, data).filter(
      (r) => r.time + 60 <= nowIST() && dateOf(r.time) === date,
    ),
  };
}

export default function BasketScanner({
  visible,
  baskets,
  save,
  open,
  notify,
  perspective,
}: Props) {
  const [selected, select] = useState(baskets[0]?.id);
  const basket = baskets.find((b) => b.id === selected);
  const [editing, edit] = useState<Basket>();
  const [finder, find] = useState(false);
  const [running, run] = useState(false);
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  const [hits, setHits] = useState<Hit[]>([]);
  const [custom, setCustom] = useState(false);
  const [minutes, setMinutes] = useState(5),
    [threshold, setThreshold] = useState(2),
    [unit, setUnit] = useState("%");
  const [direction, setDirection] = useState("Both"),
    [alerts, arm] = useState(false);
  const [now, tick] = useState(nowIST);
  const [progress, setProgress] = useState("");
  const bound = useRef(new Map<string, Bound>());
  const day = dateOf(now);
  const previousDay = useRef(day);
  // Keep the event list when inspecting a chart, but never poll hidden baskets.
  useEffect(() => {
    if (!visible) {
      run(false);
      find(false);
    } else tick(nowIST());
  }, [visible]);
  useEffect(() => {
    if (day !== previousDay.current) {
      previousDay.current = day;
      reset();
    }
  }, [day]);
  function reset() {
    run(false);
    setReadings({});
    setHits([]);
    bound.current = new Map();
    setProgress("");
  }
  useEffect(() => {
    if (!visible || !running || !basket || dateOf(nowIST()) !== day) return;
    const items = basket.items,
      controller = new AbortController(),
      signal = controller.signal;
    let busy = false;
    async function scan() {
      if (busy || document.hidden || signal.aborted) return;
      busy = true;
      try {
        for (const [i, item] of items.entries()) {
          if (signal.aborted || document.hidden) return;
          if (day !== dateOf(nowIST())) {
            tick(nowIST());
            reset();
            return;
          }
          setProgress(`Reading ${i + 1} of ${items.length}`);
          const result = await read(item, bound.current, signal).catch(
            (): Reading => ({
              instrument: item,
              rows: [],
              error: "Feed unavailable",
            }),
          );
          if (signal.aborted) return;
          setReadings((prev) => ({ ...prev, [item.key]: result }));
          tick(nowIST());
        }
        setProgress("Checked " + clockLabel(nowIST()) + " IST");
      } finally {
        busy = false;
      }
    }
    scan();
    const timer = setInterval(() => {
      if (items.some((i) => tradingHours(i.segment))) scan();
    }, 60000);
    const ageTimer = setInterval(() => {
      if (!document.hidden) tick(nowIST());
    }, 10000);
    document.addEventListener("visibilitychange", scan);
    return () => {
      controller.abort();
      clearInterval(timer);
      clearInterval(ageTimer);
      document.removeEventListener("visibilitychange", scan);
    };
  }, [visible, running, basket, day]);
  useEffect(() => {
    if (!visible || !running || !basket || document.hidden) return;
    const next: Hit[] = [];
    for (const { instrument, layout, rows } of Object.values(readings)) {
      const move = recentMovement(rows, minutes, now);
      if (
        !layout ||
        !move ||
        !move.delta ||
        Math.abs(unit === "%" ? move.percent : move.delta) < threshold
      )
        continue;
      if (
        direction !== "Both" &&
        (direction === "Expansion") !== move.delta > 0
      )
        continue;
      const event = { instrument, layout, move, window: minutes };
      if (hits.some((h) => idOf(h) === idOf(event))) continue;
      next.push(event);
      if (alerts)
        notify(
          "basket/" + basket.id + "/" + idOf(event),
          `${basket.name} · ${instrument.symbol} ${layout.call} · ${signed(move.percent)}% in ${minutes}m`,
          move.end.time,
        );
    }
    if (next.length)
      setHits((old) =>
        [...next, ...old]
          .sort((a, b) => b.move.end.time - a.move.end.time)
          .slice(0, Math.max(100, basket.items.length)),
      );
  }, [
    visible,
    readings,
    minutes,
    threshold,
    unit,
    direction,
    alerts,
    notify,
    basket,
    running,
    now,
    hits,
  ]);
  if (!visible) return null;
  const duplicate =
    editing &&
    baskets.some(
      (b) =>
        b.id !== editing.id &&
        b.name.toLowerCase() === editing.name.trim().toLowerCase(),
    );
  function member(item: Instrument) {
    if (editing) edit({ ...editing, items: toggleMember(editing.items, item) });
  }
  return (
    <section className="basket-scanner" aria-label="Basket scanner">
      <header>
        <div>
          <h1>Spike scanner</h1>
          <p>Track changes in paired call and put premiums.</p>
        </div>
        <button
          onClick={() => {
            run(false);
            edit({ id: crypto.randomUUID(), name: "", items: [] });
          }}
        >
          <Plus />
          New basket
        </button>
      </header>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editing.items.length || !editing.name.trim() || duplicate)
              return;
            reset();
            save([
              ...baskets.filter((b) => b.id !== editing.id),
              { ...editing, name: editing.name.trim() },
            ]);
            select(editing.id);
            edit(undefined);
          }}
        >
          <label>
            Basket name
            <input
              autoFocus
              required
              maxLength={48}
              placeholder="e.g. Index premiums"
              value={editing.name}
              onChange={(e) => edit({ ...editing, name: e.target.value })}
            />
          </label>
          <button type="button" onClick={() => find(true)}>
            <Plus />
            Add instruments
          </button>
          {duplicate && <p>Choose a unique name.</p>}
          <div className="basket-members">
            {editing.items.map((i) => (
              <button key={i.key} type="button" onClick={() => member(i)}>
                {i.symbol} · {exchangeOf(i.segment)}{" "}
                {i.expiry && shortDate(i.expiry)} <X />
              </button>
            ))}
          </div>
          {finder && (
            <Finder
              basket
              options
              list={editing.items}
              choose={member}
              toggle={member}
              close={() => find(false)}
            />
          )}
          <footer>
            <button type="button" onClick={() => edit(undefined)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={
                !editing.name.trim() || !editing.items.length || duplicate
              }
            >
              Save basket ({editing.items.length})
            </button>
            {baskets.some((b) => b.id === editing.id) && (
              <button
                type="button"
                aria-label="Delete basket"
                onClick={() => {
                  if (!confirm("Delete this basket?")) return;
                  reset();
                  const next = baskets.filter((b) => b.id !== editing.id);
                  save(next);
                  select(next[0]?.id);
                  edit(undefined);
                }}
              >
                <Trash2 />
              </button>
            )}
          </footer>
        </form>
      ) : !basket ? (
        <div className="basket-empty">
          <Radar />
          <h2>Watch premium moves together</h2>
          <p>
            Create a basket of indices, stocks or commodities. Choose the time
            window and size of move you want to catch.
          </p>
        </div>
      ) : (
        <>
          <div className="scan-config">
            <div className="basket-tools basket-picker">
              <select
                aria-label="Active basket"
                value={basket.id}
                onChange={(e) => {
                  reset();
                  select(e.target.value);
                }}
              >
                {baskets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.items.length})
                  </option>
                ))}
              </select>
              <button
                aria-label="Edit basket"
                onClick={() => {
                  run(false);
                  edit(basket);
                }}
              >
                <Pencil />
              </button>
              <span
                className="scan-progress"
                role="status"
                data-running={running}
              >
                {running ? progress || "Starting…" : "Paused"}
              </span>
              <button
                className="primary"
                onClick={() => {
                  tick(nowIST());
                  run(!running);
                }}
              >
                {running ? (
                  <>
                    <Pause />
                    Pause
                  </>
                ) : (
                  <>
                    <Play />
                    Start scan
                  </>
                )}
              </button>
              <button onClick={reset}>Reset strikes</button>
            </div>
            <div className="basket-tools scan-filters">
              <label>
                Direction
                <select
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value);
                    setHits([]);
                  }}
                >
                  {["Both", "Expansion", "Contraction"].map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                Minimum move
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={threshold}
                  onChange={(e) => {
                    setThreshold(Math.max(0, +e.target.value));
                    setHits([]);
                  }}
                />
              </label>
              <label>
                Unit
                <select
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value);
                    setHits([]);
                  }}
                >
                  <option>%</option>
                  <option>pts</option>
                </select>
              </label>
              <label>
                Window
                <select
                  value={custom ? "custom" : minutes}
                  onChange={(e) => {
                    setCustom(e.target.value === "custom");
                    if (e.target.value !== "custom")
                      setMinutes(+e.target.value);
                    setHits([]);
                  }}
                >
                  {[1, 3, 5, 15, 30].map((n) => (
                    <option key={n} value={n}>
                      {n}m
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
              </label>
              {custom && (
                <label>
                  Minutes
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={minutes}
                    onChange={(e) => {
                      setMinutes(
                        Math.max(
                          1,
                          Math.min(1440, Math.floor(+e.target.value)),
                        ),
                      );
                      setHits([]);
                    }}
                  />
                </label>
              )}
              <button aria-pressed={alerts} onClick={() => arm(!alerts)}>
                {alerts ? "Alerts on" : "Alerts off"}
              </button>
            </div>
            <p>
              The first scan locks synthetic ATM for the nearest expiry. Checks
              run every minute while this tab is visible during the session.
            </p>
          </div>
          <div className="scan-list">
            <div className="scan-columns">
              <span>Instrument</span>
              <span>Locked strike</span>
              <span>Premium</span>
              <span>{minutes}m move</span>
            </div>
            {basket.items.map((i) => {
              const reading = readings[i.key],
                latest = reading?.rows.at(-1),
                move = reading && recentMovement(reading.rows, minutes, now);
              return (
                <div key={i.key}>
                  <div>
                    <b>{i.symbol}</b>
                    <small>{exchangeOf(i.segment)}</small>
                  </div>
                  <div>
                    {reading?.layout
                      ? reading.layout.call.toLocaleString("en-IN")
                      : "—"}
                    <small>
                      {reading?.layout && shortDate(reading.layout.expiry)}
                    </small>
                  </div>
                  <div>
                    {latest ? money(latest.premium) + " pts" : "—"}
                    <small>{latest && clockLabel(latest.time) + " IST"}</small>
                  </div>
                  <span
                    className={move ? premiumTone(move.delta, perspective) : ""}
                  >
                    {move
                      ? signed(move.percent) + "%"
                      : (reading?.error ??
                        (latest
                          ? "Stale or missing data"
                          : running
                            ? "Waiting"
                            : "—"))}
                  </span>
                </div>
              );
            })}
          </div>
          <h2>Moves · {hits.length}</h2>
          {!hits.length && (
            <div className="scan-empty-moves">
              <Radar size={22} />
              <p>
                {running
                  ? "No matches yet."
                  : "Start the scan to look for moves."}{" "}
                Select a match to replay that minute.
              </p>
            </div>
          )}
          {hits.map((h) => (
            <button
              key={idOf(h)}
              className="basket-event"
              onClick={() => open(h.instrument, h.layout, h.move.end.time)}
            >
              <div>
                <b>
                  {h.instrument.symbol} ·{" "}
                  {h.layout.call.toLocaleString("en-IN")}
                </b>
                <small>
                  {shortDate(h.layout.expiry)} · {clockLabel(h.move.end.time)}{" "}
                  IST
                </small>
              </div>
              <div>
                {money(h.move.start.premium)} → {money(h.move.end.premium)}
                <small>
                  CE {signed(h.move.ce)} · PE {signed(h.move.pe)}
                </small>
              </div>
              <div className={premiumTone(h.move.delta, perspective)}>
                {signed(h.move.delta)} pts
                <small>
                  {signed(h.move.percent)}% · {h.window}m
                </small>
              </div>
            </button>
          ))}
        </>
      )}
    </section>
  );
}
