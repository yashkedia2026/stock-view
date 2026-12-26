import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { ChartColumn, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { market } from "../lib/account";
import {
  derivativesFor,
  commodity,
  money,
  nowIST,
  startDay,
  tradingHours,
  type Instrument,
  type Quote,
} from "../lib/market";
import {
  chainRows,
  maxPain,
  estimateGreeks,
  minuteAt,
  type Snapshot,
  totals,
  type Expiry,
  type History,
} from "../lib/option-chain";
import {
  atm as nearestPair,
  quotedFuture,
  syntheticFuture,
} from "../lib/premium";
import { useChain, useReference } from "./use-chain";
import { InterestPlot } from "./oi-plot";
import {
  DisplayControls,
  UnitsHelp,
  type DisplayProps,
} from "./display-controls";
import { countIn, formatCount, validLot } from "../lib/display";

type Props = DisplayProps & {
  active: Instrument;
  quote?: Quote;
  onSearch: () => void;
  onPair?: (expiry: string, strike: number, time?: number) => void;
  onContext?: (expiry: string, time?: number) => void;
  initialExpiry?: string;
  initialTime?: number;
};
const dateLabel = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
const clock = (time: number) =>
  new Date(time * 1000).toISOString().slice(11, 16);

function OITimeline({
  history,
  keys,
  futureKey,
}: {
  history: History;
  keys: { key: string; label: string }[];
  futureKey?: string;
}) {
  const lines = [
    ...keys,
    ...(futureKey ? [{ key: futureKey, label: "Future" }] : []),
  ]
    .map((series) => ({
      ...series,
      points: (history[series.key] ?? []).filter((p) => p[2] != null),
    }))
    .filter((s) => s.points.length > 1);
  if (!lines.length)
    return <p>Minute OI history is not available for this selection.</p>;
  const times = lines.flatMap((l) => l.points.map((p) => p[0]));
  const minT = Math.min(...times),
    maxT = Math.max(...times);
  const maxOi = Math.max(
    1,
    ...lines.flatMap((l) => l.points.map((p) => p[2] ?? 0)),
  );
  return (
    <div className="oi-timeline">
      <svg
        viewBox="0 0 600 160"
        role="img"
        aria-label="Open interest by minute for selected option strikes and future"
      >
        <line x1="30" y1="140" x2="590" y2="140" stroke="currentColor" />
        {lines.map((l, i) => (
          <polyline
            key={l.key}
            fill="none"
            stroke={
              [
                "#60a5fa",
                "#fb7185",
                "#34d399",
                "#fbbf24",
                "#c084fc",
                "#f97316",
              ][i % 6]
            }
            strokeWidth="2"
            points={l.points
              .map(
                (p) =>
                  `${30 + ((p[0] - minT) / Math.max(1, maxT - minT)) * 560},${140 - ((p[2] ?? 0) / maxOi) * 125}`,
              )
              .join(" ")}
          />
        ))}
      </svg>
      <div>
        {lines.map((l, i) => (
          <span
            key={l.key}
            style={{
              marginRight: 10,
              color: [
                "#60a5fa",
                "#fb7185",
                "#34d399",
                "#fbbf24",
                "#c084fc",
                "#f97316",
              ][i % 6],
            }}
          >
            {l.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function OpenInterestView({
  active,
  quote,
  onSearch,
  onPair,
  onContext,
  initialExpiry,
  initialTime,
  display,
  setDisplay,
}: Props) {
  const [dates, setDates] = useState<Expiry[]>();
  const [expiry, setExpiry] = useState(initialExpiry ?? active.expiry);
  const [compareExpiry, setCompareExpiry] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const segment = derivativesFor(active.segment);
  const today = startDay(nowIST());
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    setDates(undefined);
    market<Expiry[]>(
      "chain",
      { segment, symbol: active.symbol, key: active.key },
      abort.signal,
    )
      .then((data) => {
        if (!abort.signal.aborted) setDates(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [active.symbol, active.key, segment, attempt, today]);
  const chain = dates?.find((d) => d.date === expiry) ?? dates?.[0];
  if (!chain || !dates)
    return (
      <div className="empty oi-empty" role="status">
        <ChartColumn />
        {failed
          ? "Couldn’t load the option chain."
          : dates
            ? "No listed options for " + active.symbol
            : "Loading option chain…"}
        {failed && (
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        )}
        {dates && (
          <button className="link" onClick={onSearch}>
            Search for another instrument
          </button>
        )}
      </div>
    );
  return (
    <section className="oi-workspace" aria-label="Open Interest">
      <ExpiryView
        key={chain.date}
        {...{
          active,
          quote,
          chain,
          dates,
          setExpiry,
          display,
          setDisplay,
          onPair,
          onContext,
          initialTime:
            !initialExpiry || initialExpiry === chain.date
              ? initialTime
              : undefined,
          compareExpiry,
          setCompareExpiry,
        }}
      />
      {compareExpiry && dates.find((d) => d.date === compareExpiry) && (
        <section aria-label={"Expiry comparison " + dateLabel(compareExpiry)}>
          <h3>Comparison · {dateLabel(compareExpiry)}</h3>
          <ExpiryView
            key={compareExpiry}
            {...{ active, quote, dates, display, setDisplay, onPair }}
            chain={dates.find((d) => d.date === compareExpiry)!}
            setExpiry={() => {}}
          />
        </section>
      )}
    </section>
  );
}

function ExpiryView({
  active,
  quote,
  chain,
  dates,
  setExpiry,
  onPair,
  onContext,
  initialTime,
  compareExpiry,
  setCompareExpiry,
  display,
  setDisplay,
}: Pick<Props, "active" | "quote"> &
  DisplayProps & {
    chain: Expiry;
    dates: Expiry[];
    setExpiry: (date: string) => void;
    onPair?: (expiry: string, strike: number, time?: number) => void;
    onContext?: Props["onContext"];
    initialTime?: number;
    compareExpiry?: string;
    setCompareExpiry?: (date: string) => void;
  }) {
  const [range, setRange] = useState(10);
  const [lowerStrike, setLowerStrike] = useState("");
  const [upperStrike, setUpperStrike] = useState("");
  const [showTimeline, setShowTimeline] = useState(false);
  const [showBuildup, setShowBuildup] = useState(false);
  const [period, setPeriod] = useState(0);
  const [replay, setReplay] = useState(initialTime);
  const [showPCR, setShowPCR] = useState(false);
  const [showMaxPain, setShowMaxPain] = useState(false);
  const [showGreeks, setShowGreeks] = useState(false);
  const [rate, setRate] = useState(6.5);
  const [volatility, setVolatility] = useState(20);
  const inLots = commodity(active.segment);
  const refIds = [chain.spot, chain.future]
    .filter((id) => id && id !== active.key)
    .join(",");
  const refs = useReference(refIds, active.segment);
  const price = (id?: string) =>
    id === active.key
      ? quote?.price
      : id
        ? refs.prices?.[id]?.price
        : undefined;
  const spot = price(chain.spot),
    future = price(chain.future);
  const refKey = (spot ? chain.spot : chain.future) ?? "";
  const refPrice = spot ?? future;
  const label = spot
    ? "Spot"
    : active.segment === "NSECO" && chain.futureExpiry
      ? "Ref. future " + dateLabel(chain.futureExpiry)
      : "Future";
  const { strikes } = chain;
  function selectContracts(snapshot: Snapshot, history: History) {
    const marker =
      replay == null ? refPrice : minuteAt(history[refKey], replay)?.[1];
    const seed = nearestPair(chain, marker);
    let synthetic: number | undefined;
    if (seed && replay != null) {
      const c = minuteAt(history[seed.CE], replay);
      const p = minuteAt(history[seed.PE], replay);
      if (c?.[3] !== 0 && p?.[3] !== 0)
        synthetic = syntheticFuture(seed.strike, c?.[1], p?.[1]);
    } else if (seed) {
      const now = nowIST();
      const c = snapshot.quotes[seed.CE],
        p = snapshot.quotes[seed.PE];
      if (
        !tradingHours(active.segment, now) ||
        (c &&
          p &&
          now - Math.min(c.updated, p.updated) <= 90 &&
          Math.max(c.updated, p.updated) <= now + 2)
      )
        synthetic = quotedFuture(seed, snapshot.quotes, undefined, 30);
    }
    const target = nearestPair(chain, synthetic);
    const center = target ? strikes.indexOf(target) : -1;
    const ranged = !range
      ? strikes
      : center < 0
        ? []
        : strikes.slice(Math.max(0, center - range), center + range + 1);
    const selected = ranged.filter(
      (s) =>
        (!lowerStrike || s.strike >= +lowerStrike) &&
        (!upperStrike || s.strike <= +upperStrike),
    );
    // Fetch the seed even if it falls outside the synthetic range or custom bounds.
    const pivot = target?.strike ?? marker ?? 0;
    const keys = [...selected]
      .sort((a, b) => Math.abs(a.strike - pivot) - Math.abs(b.strike - pivot))
      .flatMap((s) => [s.CE, s.PE]);
    const initial = seed ?? nearestPair(chain, refPrice);
    const ids = [
      ...new Set(
        [initial?.CE, initial?.PE, ...keys, chain.future].filter(Boolean),
      ),
    ].join(",");
    return { ids, selected, marker, synthetic, atm: target?.strike };
  }
  const feed = useChain(
    selectContracts,
    refKey,
    active.segment,
    refKey === active.key ? quote : refs.prices?.[refKey],
  );
  const { selected, marker, synthetic, atm } = feed.selection;
  const now = nowIST(),
    day = startDay(now);
  const start = day + (inLots ? 32400 : 33300);
  const latest = Math.min(
    day + (inLots ? 86040 : 55740),
    Math.floor(now / 60) * 60,
  );
  const end = replay ?? latest;
  const baseline = period ? end - period * 60 : start;
  const rows = chainRows(
    selected,
    feed.snapshot,
    feed.history,
    baseline,
    replay,
  );
  const { calls, puts, ratio } = totals(rows);
  const pain = range === 0 ? maxPain(rows) : undefined;
  const index = active.kind === "INDEX" || !!chain.indexDerivative;
  const lotSize = validLot(chain.lotSize) ? chain.lotSize : undefined;
  const fixedUnit = inLots ? "Lots" : !lotSize ? "Qty" : undefined;
  const unit = fixedUnit ?? display.unit;
  const count = (value: number | undefined, side: "call" | "put") => {
    if (
      rows.some((row) => countIn(row[side].oi, unit, lotSize, inLots) == null)
    )
      return "—";
    return formatCount(countIn(value, unit, lotSize, inLots), display.format);
  };
  const windowLabel = period
    ? period < 60
      ? period + " min"
      : period / 60 + " hr"
    : "Full day";
  const rangeLabel = range ? "ATM ±" + range : "All strikes";
  const updated = Math.max(
    0,
    ...selected.flatMap((s) =>
      [s.CE, s.PE].map((k) =>
        k ? (feed.snapshot.interest[k]?.updated ?? 0) : 0,
      ),
    ),
  );
  const missing = rows.every(
    (row) => row.call.oi == null && row.put.oi == null,
  );
  const hasHistory = Object.values(feed.history).some((series) =>
    series.some((p) => p[2] != null && p[0] >= start && p[0] < latest),
  );
  return (
    <>
      <div className="oi-controls" aria-label="Open interest chart controls">
        <label>
          Expiry
          <select
            disabled={!setCompareExpiry}
            aria-label="Expiry"
            value={chain.date}
            onChange={(e) => {
              if (e.target.value === compareExpiry) setCompareExpiry?.("");
              setExpiry(e.target.value);
              onContext?.(e.target.value);
            }}
          >
            {dates.map((d) => (
              <option key={d.date} value={d.date}>
                {dateLabel(d.date)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Strikes
          <select
            aria-label="Strike range"
            value={range}
            onChange={(e) => setRange(+e.target.value)}
          >
            {[5, 10, 15, 20, 0].map((n) => (
              <option key={n} value={n}>
                {n ? "ATM ±" + n : "All"}
              </option>
            ))}
          </select>
        </label>
        <Dialog.Root>
          <Dialog.Trigger
            className="oi-settings"
            aria-label="Advanced open interest settings"
          >
            <SlidersHorizontal />
            Settings
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="overlay oi-settings-shade" />
            <Dialog.Content
              className="oi-settings-sheet"
              aria-describedby={undefined}
            >
              <header>
                <Dialog.Title>Open interest settings</Dialog.Title>
                <UnitsHelp {...{ inLots, lotSize }} />
                <Dialog.Close className="icon" aria-label="Close settings">
                  <X />
                </Dialog.Close>
              </header>
              {setCompareExpiry && (
                <label className="oi-compare-select">
                  Compare expiry
                  <select
                    aria-label="Compare expiry"
                    value={compareExpiry ?? ""}
                    onChange={(e) => setCompareExpiry?.(e.target.value)}
                  >
                    <option value="">Off</option>
                    {dates
                      .filter((d) => d.date !== chain.date)
                      .map((d) => (
                        <option key={d.date} value={d.date}>
                          {dateLabel(d.date)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Min strike
                <input
                  aria-label="Minimum strike"
                  type="number"
                  value={lowerStrike}
                  placeholder={String(strikes[0]?.strike ?? "")}
                  onChange={(e) => setLowerStrike(e.target.value)}
                />
              </label>
              <label>
                Max strike
                <input
                  aria-label="Maximum strike"
                  type="number"
                  value={upperStrike}
                  placeholder={String(strikes.at(-1)?.strike ?? "")}
                  onChange={(e) => setUpperStrike(e.target.value)}
                />
              </label>
              <label>
                OI change
                <select
                  aria-label="OI change window"
                  value={period}
                  onChange={(e) => setPeriod(+e.target.value)}
                >
                  {[0, 3, 5, 10, 15, 30, 60, 120, 180].map((n) => (
                    <option key={n} value={n}>
                      {n ? (n < 60 ? n + " min" : n / 60 + " hr") : "Full day"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Custom window (min)
                <input
                  aria-label="Custom OI window in minutes"
                  type="number"
                  min={1}
                  max={375}
                  value={period || ""}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    if (e.target.value === "") setPeriod(0);
                    else if (Number.isFinite(value))
                      setPeriod(Math.max(1, Math.min(375, Math.floor(value))));
                  }}
                />
              </label>
              <DisplayControls {...{ display, setDisplay, fixedUnit }} />
              <label className="oi-toggle">
                <input
                  type="checkbox"
                  checked={showPCR}
                  onChange={(e) => setShowPCR(e.target.checked)}
                />
                PCR line
              </label>
              <label className="oi-toggle">
                <input
                  type="checkbox"
                  checked={showGreeks}
                  onChange={(e) => setShowGreeks(e.target.checked)}
                />
                Estimated Greeks
              </label>
              <label className="oi-toggle">
                <input
                  type="checkbox"
                  checked={showTimeline}
                  onChange={(e) => setShowTimeline(e.target.checked)}
                />
                OI timelines
              </label>
              <label className="oi-toggle">
                <input
                  type="checkbox"
                  checked={showBuildup}
                  onChange={(e) => setShowBuildup(e.target.checked)}
                />
                Price vs OI
              </label>
              {showGreeks && (
                <>
                  <label>
                    Rate (%)
                    <input
                      aria-label="Greek interest rate percent"
                      type="number"
                      step="0.1"
                      value={rate}
                      onChange={(e) => setRate(+e.target.value)}
                    />
                  </label>
                  <label>
                    Volatility (%)
                    <input
                      aria-label="Greek volatility percent"
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={volatility}
                      onChange={(e) => setVolatility(+e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="oi-toggle">
                <input
                  type="checkbox"
                  checked={showMaxPain}
                  onChange={(e) => setShowMaxPain(e.target.checked)}
                />
                Max pain
              </label>
              <Dialog.Close className="oi-settings-done">Done</Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
      {!refPrice && range ? (
        <div className="empty oi-empty">
          {refs.failed || refs.prices || !refIds
            ? "Underlying price unavailable"
            : "Finding the ATM strike…"}
          <button className="link" onClick={() => setRange(0)}>
            Show all strikes
          </button>
        </div>
      ) : (
        <>
          <div className="oi-summary">
            {inLots ? (
              <span>
                OI unit <b>Trading lots</b>
              </span>
            ) : (
              <span>
                Lot size <b>{lotSize?.toLocaleString("en-IN") ?? "—"}</b>
              </span>
            )}
            <span className="oi-call">
              Call OI ({unit}) <b>{count(calls, "call")}</b>
            </span>
            <span className="oi-put">
              Put OI ({unit}) <b>{count(puts, "put")}</b>
            </span>
            <span title="Total put OI divided by total call OI across the displayed strikes">
              PCR · {rangeLabel} <b>{ratio?.toFixed(2) ?? "—"}</b>
            </span>
            <div className="spacer" />
            {marker != null && (
              <span>
                {label} ({index ? "pts" : "₹"}) <b>{money(marker)}</b>
              </span>
            )}
            {spot && future && replay == null && (
              <span title={chain.futureExpiry && dateLabel(chain.futureExpiry)}>
                Future ({index ? "pts" : "₹"}) <b>{money(future)}</b>
              </span>
            )}
            <span>
              Synthetic future{" "}
              <b>{synthetic == null ? "—" : money(synthetic)}</b>
            </span>
            <span className="oi-atm">
              ATM <b>{atm?.toLocaleString("en-IN") ?? "—"}</b>
            </span>
            {showMaxPain && (
              <span title="Expiry payoff minimum from current OI across all strikes. Assumes equal contract multipliers.">
                Max pain{" "}
                <b>
                  {pain?.toLocaleString("en-IN") ??
                    (range ? "Select All strikes" : "—")}
                </b>
              </span>
            )}
          </div>
          {showGreeks && (
            <div className="oi-status">
              Estimated European Black–Scholes Greeks per underlying unit. Uses
              current spot, {dateLabel(chain.date)} expiry, rate {rate}% and
              volatility {volatility}%. Values are model estimates, not broker
              Greeks.
              {refPrice && (
                <div className="oi-greeks">
                  <table>
                    <thead>
                      <tr>
                        <th>Strike</th>
                        <th>Leg</th>
                        <th>Delta</th>
                        <th>Gamma</th>
                        <th>Theta/day</th>
                        <th>Vega/1%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.flatMap((s) =>
                        (["call", "put"] as const).map((side) => {
                          const expiryMs = new Date(
                            chain.date + "T15:30:00+05:30",
                          ).getTime();
                          const g = estimateGreeks(
                            side,
                            refPrice,
                            s.strike,
                            Math.max(1, expiryMs - Date.now()) /
                              (365 * 86400000),
                            rate,
                            volatility,
                          );
                          return (
                            <tr key={s.strike + side}>
                              <td>{s.strike}</td>
                              <td>{side}</td>
                              <td>{g?.delta.toFixed(3) ?? "—"}</td>
                              <td>{g?.gamma.toFixed(5) ?? "—"}</td>
                              <td>{g?.theta.toFixed(3) ?? "—"}</td>
                              <td>{g?.vega.toFixed(3) ?? "—"}</td>
                            </tr>
                          );
                        }),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <div className="oi-options">
            <div role="group" aria-label="Show OI change as">
              <button
                aria-pressed={!display.percentChange}
                onClick={() => setDisplay({ ...display, percentChange: false })}
              >
                Change ({unit})
              </button>
              <button
                aria-pressed={display.percentChange}
                onClick={() => setDisplay({ ...display, percentChange: true })}
              >
                Change (%)
              </button>
            </div>
            <div role="group" aria-label="Quick change windows">
              {[5, 15, 30, 60, 0].map((n) => (
                <button
                  key={n}
                  aria-pressed={period === n}
                  onClick={() => setPeriod(n)}
                >
                  {n === 0 ? "Day" : n === 60 ? "1h" : n + "m"}
                </button>
              ))}
            </div>
          </div>
          {range && atm == null ? (
            <div className="empty oi-empty" role="status">
              {feed.loading && !feed.failed
                ? "Finding synthetic ATM…"
                : "Synthetic future unavailable for this selection."}
              <button className="link" onClick={() => setRange(0)}>
                Show all strikes
              </button>
            </div>
          ) : !rows.length ? (
            <div className="empty oi-empty">
              No strikes within these bounds.
            </div>
          ) : missing && replay == null ? (
            <div className="empty oi-empty" role="status">
              <ChartColumn />
              {feed.failed
                ? "Couldn’t load open interest."
                : feed.loading
                  ? "Loading open interest…"
                  : "Open interest unavailable for this expiry."}
            </div>
          ) : (
            <InterestPlot
              {...{
                rows,
                expiry: chain.date,
                selectedTime: replay,
                onPair,
                marker: synthetic,
                atm,
                showPCR,
                display,
                unit,
                lotSize,
                inLots,
                index,
                windowLabel,
              }}
              loading={feed.remaining > 0 && !feed.historyError}
            />
          )}
          {showTimeline && (
            <OITimeline
              history={feed.history}
              keys={selected
                .flatMap((s) => [
                  { key: s.CE ?? "", label: `${s.strike} CE` },
                  { key: s.PE ?? "", label: `${s.strike} PE` },
                ])
                .filter((x) => x.key)
                .slice(0, 6)}
              futureKey={chain.future}
            />
          )}
          {showBuildup && (
            <div className="oi-buildup">
              <h3>Price vs OI buildup</h3>
              <p>
                Selected minute premium and OI changes for displayed strikes. OI
                change follows the selected window.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Strike</th>
                    <th>Call premium</th>
                    <th>Call OI</th>
                    <th>Call change</th>
                    <th>Put premium</th>
                    <th>Put OI</th>
                    <th>Put change</th>
                    <th>Signal</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const signal =
                      r.call.change == null || r.put.change == null
                        ? "Incomplete"
                        : r.call.change > 0 && r.put.change < 0
                          ? "Call buildup"
                          : r.call.change < 0 && r.put.change > 0
                            ? "Put buildup"
                            : r.call.change > 0 && r.put.change > 0
                              ? "Both added"
                              : r.call.change < 0 && r.put.change < 0
                                ? "Both reduced"
                                : "Mixed";
                    return (
                      <tr key={r.strike}>
                        <th>{r.strike}</th>
                        <td>
                          {r.call.price == null ? "—" : money(r.call.price)}
                        </td>
                        <td>
                          {countIn(r.call.oi, unit, lotSize, inLots) == null
                            ? "—"
                            : formatCount(
                                countIn(r.call.oi, unit, lotSize, inLots),
                                display.format,
                              )}
                        </td>
                        <td>
                          {countIn(r.call.change, unit, lotSize, inLots) == null
                            ? "—"
                            : formatCount(
                                countIn(r.call.change, unit, lotSize, inLots),
                                display.format,
                              )}
                        </td>
                        <td>
                          {r.put.price == null ? "—" : money(r.put.price)}
                        </td>
                        <td>
                          {countIn(r.put.oi, unit, lotSize, inLots) == null
                            ? "—"
                            : formatCount(
                                countIn(r.put.oi, unit, lotSize, inLots),
                                display.format,
                              )}
                        </td>
                        <td>
                          {countIn(r.put.change, unit, lotSize, inLots) == null
                            ? "—"
                            : formatCount(
                                countIn(r.put.change, unit, lotSize, inLots),
                                display.format,
                              )}
                        </td>
                        <td>{signal}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="oi-time">
            <span>{clock(start)}</span>
            <input
              type="range"
              aria-label="Replay time"
              min={start}
              max={Math.max(start, latest)}
              step={60}
              disabled={!hasHistory}
              value={end}
              aria-valuetext={clock(end) + " IST"}
              onChange={(e) => {
                const time = +e.target.value;
                onContext?.(chain.date, time === latest ? undefined : time);
                setReplay(time === latest ? undefined : time);
              }}
            />
            <span>
              {replay != null
                ? "Replay " + clock(replay)
                : updated
                  ? (updated < day
                      ? dateLabel(new Date(updated * 1000).toISOString()) + " "
                      : "") +
                    "OI " +
                    clock(updated)
                  : "—"}{" "}
              IST
            </span>
            <button
              disabled={replay == null}
              onClick={() => {
                setReplay(undefined);
                onContext?.(chain.date);
              }}
            >
              Latest
            </button>
          </div>
          <div className="oi-status" role="status">
            {feed.failed || feed.historyError || refs.failed ? (
              <>
                {feed.failed
                  ? "OI updates delayed"
                  : feed.historyError
                    ? "History incomplete"
                    : "Reference quotes delayed"}
                <button
                  className="link"
                  onClick={() => {
                    feed.retry();
                    if (refs.failed) refs.retry();
                  }}
                >
                  <RefreshCw /> Retry
                </button>
              </>
            ) : feed.loading ? (
              "Loading strikes…"
            ) : feed.remaining ? (
              "Loading minute history · " + feed.remaining + " contracts left"
            ) : missing ? (
              "No OI for this time"
            ) : (
              (baseline < start
                ? "Selected window starts before market open"
                : "Change from " + clock(baseline) + " IST") +
              (rows.some((r) => r.call.change == null || r.put.change == null)
                ? " · Incomplete data"
                : "") +
              (replay == null ? " · OI refreshes every 30s during trading" : "")
            )}
          </div>
        </>
      )}
    </>
  );
}
