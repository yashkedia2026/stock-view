import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Crosshair, LockKeyhole } from "lucide-react";
import {
  countIn,
  formatCount,
  preferences,
  validLot,
  type DisplaySettings,
} from "../lib/display";
import {
  commodity,
  nowIST,
  tradingHours,
  type Quote,
  type Segment,
} from "../lib/market";
import type { InterestMap } from "../lib/open-interest";
import type { Expiry } from "../lib/option-chain";
import type { Sample } from "../lib/premium";
import type { Perspective } from "../lib/trading-workspace";
import {
  atMinimum,
  pairedStrikes,
  strikeExtremes,
  strikeKeys,
  strikeRows,
  strikeWindow,
  type StrikeTableRow,
} from "../lib/strike-table";
import { useStrikeTable } from "./use-strike-table";
import styles from "./strike-table.module.css";

type Props = {
  chain: Expiry;
  segment: Segment;
  visible: boolean;
  live: boolean;
  atm?: number;
  spotATM?: number;
  syntheticATM?: number;
  referenceLabel?: string;
  selected?: number;
  fixed?: boolean;
  activeKeys?: readonly string[];
  activeQuotes?: Readonly<Record<string, Quote>>;
  display?: DisplaySettings;
  perspective?: Perspective;
  strangle?: boolean;
  replay?: Sample;
  snapshotLabel?: string;
  onSelect: (strike: number) => void;
};

const timeLabel = (time: number) =>
  new Date(time * 1000).toISOString().slice(11, 19);

function Price({
  value,
  delayed,
  perspective,
  format,
}: {
  value?: number;
  delayed?: boolean;
  perspective: Perspective;
  format: Intl.NumberFormat;
}) {
  const previous = useRef(value);
  const [flash, setFlash] = useState<{ value: number; rising: boolean }>();
  useEffect(() => {
    const last = previous.current;
    previous.current = value;
    if (last == null || value == null || last === value) {
      setFlash(undefined);
      return;
    }
    setFlash({ value, rising: value > last });
    const timer = setTimeout(() => setFlash(undefined), 500);
    return () => clearTimeout(timer);
  }, [value]);
  const tone =
    flash && flash.value === value
      ? flash.rising !== (perspective === "seller")
        ? styles.rise
        : styles.fall
      : "";
  return (
    <span
      className={`${styles.price} ${tone}`}
      key={value == null ? "missing" : value}
      title={delayed ? "Quote delayed" : undefined}
      aria-label={
        delayed ? "Quote delayed" : value == null ? "Unavailable" : undefined
      }
    >
      {value == null ? "—" : format.format(value)}
    </span>
  );
}

export function StrikeTable({
  chain,
  segment,
  visible,
  live,
  atm,
  spotATM,
  syntheticATM,
  referenceLabel = "Spot",
  selected,
  fixed = true,
  activeKeys,
  activeQuotes,
  display,
  perspective = "standard",
  strangle = false,
  replay,
  snapshotLabel = "Replay",
  onSelect,
}: Props) {
  const titleId = useId();
  const detailId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const [held, hold] = useState<number>();
  const [chosenCentre, setCentre] = useState<number>();
  const [jump, setJump] = useState<number>();
  const [now, setNow] = useState(nowIST);
  const paired = useMemo(() => pairedStrikes(chain.strikes), [chain.strikes]);
  const centre = chosenCentre ?? held ?? atm ?? selected;
  const strikes = useMemo(() => strikeWindow(paired, centre), [paired, centre]);
  const quoteIds = strikeKeys(strikes, activeKeys);
  const oiIds = strikeKeys(strikes);
  const quotes = useStrikeTable<Record<string, Quote>>(
    "quotes",
    quoteIds,
    visible,
    live,
    segment,
    5_000,
  );
  const interest = useStrikeTable<InterestMap>(
    "oi",
    oiIds,
    visible,
    live,
    segment,
    30_000,
  );

  useEffect(() => {
    setCentre(undefined);
    hold(undefined);
    setJump(undefined);
  }, [chain]);

  useEffect(() => {
    if (!visible || !live) return;
    function tick() {
      if (!document.hidden) setNow(nowIST());
    }
    tick();
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [visible, live]);

  useEffect(() => {
    if (jump == null || !visible) return;
    const container = scroller.current;
    const row = container?.querySelector<HTMLTableRowElement>(
      `[data-strike="${jump}"]`,
    );
    if (row && container) {
      container.scrollTop +=
        row.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        (container.clientHeight - row.offsetHeight) / 2;
      setJump(undefined);
    }
  }, [jump, strikes, visible]);

  const settings = preferences(display);
  const commodityLots = commodity(segment);
  const unit =
    commodityLots || (settings.unit === "Lots" && validLot(chain.lotSize))
      ? "Lots"
      : "Qty";
  const count = (value?: number) =>
    countIn(value, unit, chain.lotSize, commodityLots);
  const fmtOi = (value?: number) => formatCount(count(value), settings.format);
  const locale = settings.format === "International" ? "en-US" : "en-IN";
  const strikeFormat = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
  });
  const priceFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const fmtStrike = (value: number | undefined) =>
    value == null ? "—" : strikeFormat.format(value);
  const mergedQuotes = live
    ? {
        ...Object.fromEntries(
          Object.entries(quotes?.data ?? {}).filter(
            ([key]) => !activeKeys?.includes(key),
          ),
        ),
        ...activeQuotes,
      }
    : {};
  const rows = strikeRows(
    strikes,
    mergedQuotes,
    live ? (interest?.data ?? {}) : {},
    now,
  ).map((row): StrikeTableRow => {
    if (
      live ||
      !replay ||
      replay.call !== row.strike ||
      replay.put !== row.strike
    )
      return row;
    return {
      ...row,
      call: {
        price: replay.ce.price,
        interest: replay.ce.oi ?? undefined,
        oiTime: replay.time,
      },
      put: {
        price: replay.pe.price,
        interest: replay.pe.oi ?? undefined,
        oiTime: replay.time,
      },
      premium: replay.premium,
    };
  });
  const { min, maxCall, maxPut } = strikeExtremes(rows, count);
  const minimumRows = rows.filter((row) => atMinimum(row.premium, min));
  const priceTime = Math.max(
    0,
    ...strikes.flatMap(({ CE, PE }, i) => [
      ...(rows[i].call.price != null ? [mergedQuotes[CE]?.updated ?? 0] : []),
      ...(rows[i].put.price != null ? [mergedQuotes[PE]?.updated ?? 0] : []),
    ]),
  );
  const oiTime = Math.max(
    0,
    ...rows.flatMap((row) => [row.call.oiTime ?? 0, row.put.oiTime ?? 0]),
  );
  const marketOpen = tradingHours(segment, now);
  const marketsReady = priceTime > 0 || (!live && replay != null);
  const canJump = (target?: number) =>
    paired.some((row) => row.strike === target);
  function jumpTo(target: number | undefined, follow: boolean) {
    if (target == null) return;
    hold(undefined);
    setCentre(follow ? undefined : target);
    setJump(target);
  }
  function freeze() {
    hold((current) => current ?? centre);
  }
  function mark(value: number | undefined, max: number | undefined) {
    const amount = count(value);
    return live && amount != null && amount > 0 && amount === max;
  }

  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      hidden={!visible}
    >
      <header className={styles.header}>
        <div>
          <h3 id={titleId}>Strike chain</h3>
          <p>
            {centre != null && centre === atm
              ? "ATM ±5"
              : "Up to 11 adjacent strikes"}{" "}
            · OI in {unit === "Lots" ? "lots" : "quantity"}
          </p>
        </div>
        <div className={styles.jumps}>
          <button
            type="button"
            onClick={() => jumpTo(atm, true)}
            disabled={!canJump(atm)}
          >
            <Crosshair size={14} aria-hidden /> Jump to ATM
          </button>
          <button
            type="button"
            onClick={() => jumpTo(selected, false)}
            disabled={!canJump(selected)}
          >
            Jump to selected
          </button>
        </div>
      </header>
      <div className={styles.context} id={detailId}>
        <span>
          <strong>{referenceLabel} ATM</strong> {fmtStrike(atm)}
        </span>
        <span>
          <strong>Selected</strong> {fmtStrike(selected)}{" "}
          {fixed && selected != null && (
            <LockKeyhole size={13} aria-label="Fixed" />
          )}
        </span>
        <details>
          <summary>Strike details</summary>
          <dl>
            {spotATM != null && (
              <div>
                <dt>Spot ATM</dt>
                <dd>{fmtStrike(spotATM)}</dd>
              </div>
            )}
            <div>
              <dt>Synthetic ATM</dt>
              <dd>{fmtStrike(syntheticATM)}</dd>
            </div>
            <div>
              <dt>Minimum premium in range</dt>
              <dd>
                {min == null || !live
                  ? "—"
                  : `${priceFormat.format(min)} pts at ${minimumRows.map((row) => fmtStrike(row.strike)).join(", ")}`}
              </dd>
            </div>
          </dl>
        </details>
      </div>
      {!strikes.length ? (
        <p className={styles.empty}>
          {paired.length
            ? "Waiting for an ATM reference or a selected strike."
            : "No paired strikes for this expiry."}
        </p>
      ) : (
        <div
          ref={scroller}
          className={styles.scroll}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") freeze();
          }}
          onPointerLeave={(event) => {
            if (
              event.pointerType === "mouse" &&
              !event.currentTarget.contains(document.activeElement)
            )
              hold(undefined);
          }}
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse") {
              freeze();
              setCentre(centre);
            }
          }}
          onFocusCapture={freeze}
          onBlurCapture={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget) &&
              !event.currentTarget.matches(":hover")
            )
              hold(undefined);
          }}
        >
          <table className={styles.table} aria-describedby={detailId}>
            <thead>
              <tr>
                <th scope="col">CE OI</th>
                <th scope="col" className={styles.call}>
                  CE
                </th>
                <th scope="col" className={styles.strike}>
                  Strike
                </th>
                <th scope="col" className={styles.put}>
                  PE
                </th>
                <th scope="col">PE OI</th>
                <th scope="col">Straddle</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isAtm = row.strike === atm;
                const isSelected = row.strike === selected;
                const minimum = live && atMinimum(row.premium, min);
                const maxCe = mark(row.call.interest, maxCall);
                const maxPe = mark(row.put.interest, maxPut);
                return (
                  <tr
                    key={row.strike}
                    data-strike={row.strike}
                    className={`${isAtm ? styles.atm : ""} ${isSelected ? styles.selected : ""}`}
                    onClick={() => onSelect(row.strike)}
                  >
                    <td className={maxCe ? styles.maxCall : ""}>
                      {maxCe && (
                        <ArrowUp
                          size={12}
                          aria-label="Highest call open interest in range"
                        />
                      )}
                      {fmtOi(row.call.interest)}
                    </td>
                    <td className={styles.call}>
                      <Price
                        value={row.call.price}
                        delayed={row.call.delayed}
                        {...{ perspective, format: priceFormat }}
                      />
                    </td>
                    <th scope="row" className={styles.strike}>
                      <button
                        type="button"
                        aria-label={`Open ${fmtStrike(row.strike)} fixed straddle${isAtm ? ", ATM" : ""}${isSelected ? ", selected" : ""}`}
                        aria-current={isSelected || undefined}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(row.strike);
                        }}
                      >
                        {fmtStrike(row.strike)}
                        {isSelected && fixed && (
                          <LockKeyhole size={12} aria-hidden />
                        )}
                        {isAtm && <small>ATM</small>}
                      </button>
                    </th>
                    <td className={styles.put}>
                      <Price
                        value={row.put.price}
                        delayed={row.put.delayed}
                        {...{ perspective, format: priceFormat }}
                      />
                    </td>
                    <td className={maxPe ? styles.maxPut : ""}>
                      {maxPe && (
                        <ArrowDown
                          size={12}
                          aria-label="Highest put open interest in range"
                        />
                      )}
                      {fmtOi(row.put.interest)}
                    </td>
                    <td className={styles.total}>
                      <Price
                        value={row.premium}
                        delayed={
                          row.call.delayed || row.put.delayed || row.mismatch
                        }
                        {...{ perspective, format: priceFormat }}
                      />
                      {minimum && (
                        <small aria-label="Minimum premium in range">Min</small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <footer className={styles.footer}>
        {strangle && <p>Selecting a strike opens a fixed straddle.</p>}
        {!live ? (
          <p>
            {replay
              ? `${snapshotLabel} · ${timeLabel(replay.time)} IST · selected pair only`
              : "Live chain paused. Resume the current session for live strikes."}
          </p>
        ) : !marketOpen ? (
          <p>Outside regular polling hours.</p>
        ) : (
          <>
            {marketsReady && (
              <span>Latest leg quote {timeLabel(priceTime)} IST</span>
            )}
            {oiTime > 0 && <span>Latest OI {timeLabel(oiTime)} IST</span>}
            {(quotes?.failed || interest?.failed) && (
              <p role="status">Some strike data is delayed.</p>
            )}
            {!marketsReady && strikes.length > 0 && !quotes?.failed && (
              <p>Waiting for current leg quotes.</p>
            )}
            {rows.some(
              (row) => row.mismatch || row.call.delayed || row.put.delayed,
            ) && <p>— indicates a missing, delayed or unmatched value.</p>}
          </>
        )}
      </footer>
    </section>
  );
}

export default StrikeTable;
