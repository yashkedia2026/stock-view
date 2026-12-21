import { useEffect, useState } from "react";
import { ChartColumn, RefreshCw } from "lucide-react";
import { market } from "../lib/account";
import {
  derivativesFor,
  commodity,
  money,
  nowIST,
  startDay,
  type Instrument,
  type Quote,
} from "../lib/market";
import {
  chainRows,
  minuteAt,
  nearest,
  totals,
  type Expiry,
} from "../lib/option-chain";
import { useChain, useReference } from "./use-chain";
import { InterestPlot } from "./oi-plot";
import {
  DisplayControls,
  UnitsHelp,
  type DisplayProps,
} from "./display-controls";
import { countIn, formatCount, validLot } from "../lib/display";
import "./open-interest.css";

type Props = DisplayProps & {
  active: Instrument;
  quote?: Quote;
  onSearch: () => void;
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

export default function OpenInterestView({
  active,
  quote,
  onSearch,
  display,
  setDisplay,
}: Props) {
  const [dates, setDates] = useState<Expiry[]>();
  const [expiry, setExpiry] = useState(active.expiry);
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
        {...{ active, quote, chain, dates, setExpiry, display, setDisplay }}
      />
    </section>
  );
}

function ExpiryView({
  active,
  quote,
  chain,
  dates,
  setExpiry,
  display,
  setDisplay,
}: Pick<Props, "active" | "quote"> &
  DisplayProps & {
    chain: Expiry;
    dates: Expiry[];
    setExpiry: (date: string) => void;
  }) {
  const [range, setRange] = useState(10);
  const [period, setPeriod] = useState(0);
  const [selection, setSelection] = useState<{
    time: number;
    price?: number;
  }>();
  const replay = selection?.time;
  const [showPCR, setShowPCR] = useState(false);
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
  const centerPrice = selection?.price ?? refPrice;
  const center = centerPrice
    ? nearest(strikes, centerPrice)
    : Math.floor(strikes.length / 2);
  const selected = range
    ? strikes.slice(Math.max(0, center - range), center + range + 1)
    : strikes;
  // Load central strikes first even when the entire expiry is requested.
  const ids =
    !refPrice && range
      ? ""
      : [...selected]
          .sort(
            (a, b) =>
              Math.abs(a.strike - strikes[center].strike) -
              Math.abs(b.strike - strikes[center].strike),
          )
          .flatMap((s) => [s.CE, s.PE])
          .filter(Boolean)
          .join(",");
  const feed = useChain(
    ids,
    refKey,
    active.segment,
    refKey === active.key ? quote : refs.prices?.[refKey],
  );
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
  const marker =
    replay == null ? refPrice : minuteAt(feed.history[refKey], replay)?.[1];
  const atm = marker ? strikes[nearest(strikes, marker)].strike : undefined;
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
      <div className="oi-controls">
        <label>
          Expiry
          <select
            aria-label="Expiry"
            value={chain.date}
            onChange={(e) => setExpiry(e.target.value)}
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
        <DisplayControls {...{ display, setDisplay, fixedUnit }} />
        <label className="oi-toggle">
          <input
            type="checkbox"
            checked={showPCR}
            onChange={(e) => setShowPCR(e.target.checked)}
          />
          PCR line
        </label>
        <UnitsHelp {...{ inLots, lotSize }} />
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
            {atm != null && (
              <span className="oi-atm">
                ATM <b>{atm.toLocaleString("en-IN")}</b>
              </span>
            )}
          </div>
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
          {missing && replay == null ? (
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
                marker,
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
                setSelection(
                  time === latest
                    ? undefined
                    : {
                        time,
                        price: minuteAt(feed.history[refKey], time)?.[1],
                      },
                );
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
              onClick={() => setSelection(undefined)}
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
