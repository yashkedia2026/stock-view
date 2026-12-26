import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Plus, Star, Zap } from "lucide-react";
import { market } from "../lib/account";
import { atm, eligible, quotedFuture } from "../lib/premium";
import type { Expiry } from "../lib/option-chain";
import {
  derivativesFor,
  exchangeOf,
  expired,
  money,
  nowIST,
  signed,
  startDay,
  tradingHours,
  type Instrument,
  type Quote,
} from "../lib/market";
import {
  clockLabel,
  premiumTone,
  type Perspective,
} from "../lib/trading-workspace";

type Props = {
  active: Instrument;
  items: Instrument[];
  favourites: Instrument[];
  perspective: Perspective;
  collapsed: boolean;
  onCollapse: () => void;
  onSelect: (item: Instrument) => void;
  onFavourite: (item: Instrument) => void;
  onSearch: () => void;
};

type Reading = {
  expiry: string;
  strike: number;
  price: number;
  time: number;
  day: number;
  move?: number;
};

const sampleMs = 30_000;
const directory = new Map<string, { expires: number; chain?: Expiry }>();

async function nearestExpiry(
  item: Instrument,
  day: number,
  signal: AbortSignal,
) {
  const key = item.key + ":" + day;
  const previous = directory.get(key);
  if (previous && previous.expires > Date.now()) return previous.chain;
  const dates = await market<Expiry[]>(
    "chain",
    {
      key: item.key,
      symbol: item.symbol,
      segment: derivativesFor(item.segment),
    },
    signal,
  );
  if (!Array.isArray(dates)) return;
  const today = new Date(day * 1000).toISOString().slice(0, 10);
  const chain = dates.find(
    (option) => option.date >= today && eligible(option).length > 0,
  );
  if (directory.size > 60) directory.delete(directory.keys().next().value!);
  directory.set(key, {
    expires: Date.now() + (chain ? 15 : 2) * 60_000,
    chain,
  });
  return chain;
}

function current(
  quote: Quote | undefined,
  day: number,
  now: number,
): quote is Quote {
  return Boolean(
    quote &&
    Number.isFinite(quote.price) &&
    quote.price > 0 &&
    startDay(quote.updated) === day &&
    now - quote.updated >= -15 &&
    now - quote.updated <= 90,
  );
}

export function PremiumShortcuts({
  active,
  items,
  favourites,
  perspective,
  collapsed,
  onCollapse,
  onSelect,
  onFavourite,
  onSearch,
}: Props) {
  const entries = [
    ...new Map(
      items
        .filter(
          (item) =>
            !expired(item) &&
            !item.unavailable &&
            item.kind !== "CE" &&
            item.kind !== "PE",
        )
        .map((item) => [item.key, item]),
    ).values(),
  ];
  const [visible, visibility] = useState<string[]>([]);
  const [readings, setReadings] = useState<Record<string, Reading>>({});
  const [time, setTime] = useState(nowIST);
  const rail = useRef<HTMLDivElement>(null);
  const displayKey = entries.map((item) => item.key).join(",");
  const eligibleKeys = visible
    .filter((key) => key !== active.key)
    .slice(0, 6)
    .join(",");
  const targets = useEffectEvent(() =>
    entries.filter(
      (item) =>
        eligibleKeys.split(",").includes(item.key) &&
        tradingHours(item.segment),
    ),
  );

  useEffect(() => {
    if (collapsed || !rail.current) return;
    const node = rail.current;
    const visibleKeys = new Set<string>();
    const observer = new IntersectionObserver(
      (changes) => {
        for (const change of changes) {
          const key = (change.target as HTMLElement).dataset.shortcut!;
          if (change.isIntersecting) visibleKeys.add(key);
          else visibleKeys.delete(key);
        }
        const keys = displayKey
          .split(",")
          .filter((key) => visibleKeys.has(key));
        visibility((before) =>
          before.join(",") === keys.join(",") ? before : keys,
        );
      },
      { root: node, threshold: 0.6 },
    );
    node
      .querySelectorAll("[data-shortcut]")
      .forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [collapsed, displayKey]);

  useEffect(() => {
    if (collapsed || !eligibleKeys) return;
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function poll() {
      const now = nowIST();
      setTime(now);
      if (document.hidden || signal.aborted || busy) return;
      const instruments = targets();
      if (instruments.length === 0) return;
      busy = true;
      try {
        const day = startDay(now);
        const chains: { item: Instrument; chain: Expiry; reference: string }[] =
          [];
        for (const item of instruments) {
          if (document.hidden || signal.aborted) return;
          const chain = await nearestExpiry(item, day, signal).catch(
            () => undefined,
          );
          const reference = chain?.spot ?? chain?.future;
          if (chain && reference) chains.push({ item, chain, reference });
        }
        if (!chains.length || document.hidden || signal.aborted) return;
        const references = await market<Record<string, Quote>>(
          "quotes",
          {
            ids: [...new Set(chains.map((entry) => entry.reference))].join(","),
          },
          signal,
        );
        const seeds = chains.flatMap(({ item, chain, reference }) => {
          const spot = references[reference];
          const seed = current(spot, day, nowIST())
            ? atm(chain, spot.price)
            : undefined;
          return seed ? [{ item, chain, seed }] : [];
        });
        if (!seeds.length || document.hidden || signal.aborted) return;
        const quotes = await market<Record<string, Quote>>(
          "quotes",
          {
            ids: [
              ...new Set(seeds.flatMap(({ seed }) => [seed.CE, seed.PE])),
            ].join(","),
          },
          signal,
        );
        const pairs = seeds.flatMap(({ item, chain, seed }) => {
          const readTime = nowIST();
          if (
            !current(quotes[seed.CE], day, readTime) ||
            !current(quotes[seed.PE], day, readTime)
          )
            return [];
          const strike = atm(chain, quotedFuture(seed, quotes, undefined, 30));
          return strike
            ? [
                {
                  item,
                  expiry: chain.date,
                  strike: strike.strike,
                  call: strike.CE,
                  put: strike.PE,
                },
              ]
            : [];
        });
        if (!pairs.length || document.hidden || signal.aborted) return;
        const missing = [
          ...new Set(pairs.flatMap((pair) => [pair.call, pair.put])),
        ].filter((id) => !quotes[id]);
        if (missing.length)
          Object.assign(
            quotes,
            await market<Record<string, Quote>>(
              "quotes",
              { ids: missing.join(",") },
              signal,
            ),
          );
        if (signal.aborted) return;
        const readTime = nowIST();
        setTime(readTime);
        setReadings((before) => {
          const next = { ...before };
          for (const pair of pairs) {
            const call = quotes[pair.call],
              put = quotes[pair.put];
            if (
              !current(call, day, readTime) ||
              !current(put, day, readTime) ||
              Math.abs(call.updated - put.updated) > 30
            )
              continue;
            const old = before[pair.item.key];
            const time = Math.min(call.updated, put.updated);
            if (old && old.time >= time) continue;
            const price = call.price + put.price;
            const move =
              old &&
              old.day === day &&
              old.expiry === pair.expiry &&
              old.strike === pair.strike &&
              time - old.time <= 90
                ? (100 * (price - old.price)) / old.price
                : undefined;
            next[pair.item.key] = {
              day,
              price,
              time,
              move,
              strike: pair.strike,
              expiry: pair.expiry,
            };
          }
          return next;
        });
      } catch {
        // Hold the last valid observation and continue to show its age.
      } finally {
        busy = false;
      }
    }
    void poll();
    const ticker = setInterval(poll, sampleMs);
    const resume = () => {
      if (!document.hidden) void poll();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller.abort();
      clearInterval(ticker);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [collapsed, eligibleKeys]);

  return (
    <div className="premium-shortcuts" aria-label="Straddle shortcuts">
      <button
        type="button"
        className="shortcut-collapse"
        aria-expanded={!collapsed}
        onClick={onCollapse}
      >
        {collapsed ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
        <span>Quick switch</span>
      </button>
      {!collapsed && (
        <>
          <div className="shortcut-rail" ref={rail}>
            {entries.length === 0 && (
              <span className="shortcut-empty">
                Find an instrument to begin
              </span>
            )}
            {entries.map((item) => {
              const reading = readings[item.key];
              const selected = item.key === active.key;
              const alive = !selected && reading && time - reading.time <= 90;
              const move = alive ? reading.move : undefined;
              const starred = favourites.some(
                (entry) => entry.key === item.key,
              );
              const dte = reading
                ? (Date.parse(reading.expiry) / 1000 - startDay(time)) / 86400
                : undefined;
              return (
                <div
                  className="shortcut"
                  data-shortcut={item.key}
                  key={item.key}
                >
                  <button
                    type="button"
                    className="shortcut-star"
                    onClick={() => onFavourite(item)}
                    aria-pressed={starred}
                    aria-label={
                      (starred ? "Unfavourite " : "Favourite ") +
                      item.symbol +
                      " " +
                      exchangeOf(item.segment)
                    }
                  >
                    <Star
                      aria-hidden
                      fill={starred ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    type="button"
                    className="shortcut-open"
                    onClick={() => onSelect(item)}
                    aria-pressed={selected}
                    title={
                      reading && !selected
                        ? "Synthetic ATM " +
                          reading.strike +
                          " · " +
                          clockLabel(reading.time) +
                          " IST"
                        : exchangeOf(item.segment)
                    }
                  >
                    <strong>{item.symbol}</strong>
                    <small>{exchangeOf(item.segment)}</small>
                    {selected ? (
                      <span className="shortcut-state">Active</span>
                    ) : reading ? (
                      <>
                        <span className={!alive ? "shortcut-state" : ""}>
                          {money(reading.price)} pts
                        </span>
                        {alive ? (
                          <>
                            {move !== undefined && (
                              <span
                                className={premiumTone(move, perspective)}
                                title="Change from previous ATM snapshot"
                              >
                                {Math.abs(move) >= 2 && (
                                  <Zap aria-label="Spike" />
                                )}
                                {signed(move)}%
                              </span>
                            )}
                            {dte !== undefined && <small>{dte}d</small>}
                          </>
                        ) : (
                          <small>Last · {clockLabel(reading.time)} IST</small>
                        )}
                      </>
                    ) : (
                      <span className="shortcut-state">—</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="shortcut-add"
            aria-label="Find an instrument"
            onClick={onSearch}
          >
            <Plus aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
