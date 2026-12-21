"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  preferences,
  contractDisplay,
  countIn,
  formatCount,
  type DisplaySettings,
} from "../lib/display";
import { DisplayControls } from "./display-controls";
import OpenInterestView from "./open-interest-view";
import type { User } from "@supabase/supabase-js";
import {
  Activity,
  Bookmark,
  BookmarkCheck,
  CandlestickChart,
  ChartColumn,
  ChevronDown,
  ChevronUp,
  CircleUserRound,
  Expand,
  GripVertical,
  Info,
  List,
  Maximize2,
  Minimize2,
  Moon,
  Plus,
  Search,
  Settings2,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { Popover } from "radix-ui";
import { supabase } from "../lib/account";
import { hasOpenInterest, type OpenInterest } from "../lib/open-interest";
import {
  description,
  exchangeOf,
  expired,
  intervals,
  money,
  rangeFor,
  ranges,
  signed,
  type Instrument,
  type Interval,
  type RangeName,
  type Workspace,
} from "../lib/market";
import { Account, Finder, Mark } from "./ui";
import Chart from "./chart";
import { WatchControls } from "./watch-controls";
import {
  initialView,
  sectorFor,
  visibleRows,
  type WatchView,
} from "../lib/watchlist";
import { usePrices, useWorkspace } from "./use-market";

type Controller = ReturnType<typeof useWorkspace>;

function FeedStatus({
  open,
  delayed,
  poll,
  ended,
}: Pick<ReturnType<typeof usePrices>, "open" | "delayed" | "poll"> & {
  ended: "Expired" | "Unavailable" | undefined;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!open || ended) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [open, ended, poll.nextAt]);
  const seconds = Math.max(0, Math.ceil((poll.nextAt - now) / 1000));
  const late = delayed || (poll.pending && !seconds);
  const status =
    ended ??
    (late
      ? "Updates delayed"
      : !open
        ? "Market closed"
        : poll.pending || !seconds
          ? "Refreshing…"
          : "Next in " + seconds + "s");
  const tone = late
    ? "warning"
    : open && !ended && !poll.pending && seconds
      ? "online"
      : "";
  return (
    <span
      className={"feed " + tone}
      title={
        open && !ended
          ? "Quotes refresh every 10 seconds. Prices only change when the broker reports a new price."
          : status
      }
    >
      <i />
      {status}
    </span>
  );
}

function Price({
  value,
  main = false,
  points = false,
}: {
  value?: number;
  main?: boolean;
  points?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef(value);
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (
      value == null ||
      before == null ||
      value === before ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const color = value > before ? "var(--green)" : "var(--red)";
    const animation = ref.current?.animate(
      [
        {
          color,
          backgroundColor: `color-mix(in srgb, ${color} 17%, transparent)`,
          offset: 0,
        },
        {
          color,
          backgroundColor: `color-mix(in srgb, ${color} 17%, transparent)`,
          offset: 0.4,
        },
        { color: "var(--ink)", backgroundColor: "transparent" },
      ],
      1600,
    );
    return () => animation?.cancel();
  }, [value]);
  const Tag = main ? "strong" : "span";
  return (
    <Tag ref={ref} className="last-price">
      {value == null
        ? "—"
        : (main && !points ? "₹" : "") + money(value) + (points ? " pts" : "")}
    </Tag>
  );
}

function InterestStat({
  data,
  contract,
  item,
  display,
}: {
  item: Instrument;
  display: DisplaySettings;
  data?: OpenInterest;
  contract: string;
}) {
  const { unit, format } = contractDisplay(item, display);
  const updated = data?.updated
    ? new Date(data.updated * 1000).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: "UTC",
      })
    : "";
  return (
    <Popover.Root>
      <Popover.Trigger className="oi-stat" aria-label="Open interest details">
        <small>
          OI ({unit}) <Info aria-hidden="true" />
        </small>
        <b>{format(data?.value)}</b>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu oi-details"
          aria-label="Open interest"
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
        >
          <small>{contract}</small>
          <strong>
            {data ? format(data.value, true) + " " + unit : "OI unavailable"}
          </strong>
          {(item.segment === "NSEFO" || item.segment === "BSEFO") && (
            <small>
              Lot size {item.lotSize ?? "—"} ·{" "}
              {unit === "Qty"
                ? formatCount(
                    countIn(data?.value, "Lots", item.lotSize),
                    display.format,
                    true,
                  ) + " Lots"
                : formatCount(data?.value, display.format, true) + " Qty"}
            </small>
          )}
          <p>Open interest counts outstanding positions in this contract.</p>
          {updated && <small>Exchange update · {updated} IST</small>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export default function Terminal({ user }: { user: User | null }) {
  const app = useWorkspace(user);
  if (!app.state)
    return (
      <main className="loading">
        <img src="/icon.svg" alt="" width="38" />
        {app.problem || "Opening StockView…"}
        {app.problem && (
          <button className="primary" onClick={app.retry}>
            Retry
          </button>
        )}
        {app.problem && user && (
          <button className="link" onClick={() => supabase?.auth.signOut()}>
            Sign out
          </button>
        )}
      </main>
    );
  return <WorkspaceView app={app} state={app.state} />;
}

function WorkspaceView({ app, state }: { app: Controller; state: Workspace }) {
  const { active, interval, range, list } = state;
  const { user } = app;
  const oiMode = usePathname() === "/open-interest";
  const { quote, quotes, interest, bars, open, delayed, poll, resolve } =
    usePrices(state, !oiMode);
  const display = preferences(state.display);
  const setDisplay = (display: DisplaySettings) => update({ display });
  const contract = resolve(active);
  const points =
    active.kind === "INDEX" ||
    (active.kind === "FUT" && contract.indexDerivative);
  const counts = contractDisplay(contract, display);
  const showInterest =
    hasOpenInterest(active) && !active.unavailable && !expired(active);
  const [modal, setModal] = useState<"search" | "account" | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [edit, setEdit] = useState(false);
  const [dark, setDark] = useState(
    () => localStorage.getItem("sv-theme") !== "light",
  );
  const [volume, setVolume] = useState(true);
  const [average, setAverage] = useState(false);
  const [reset, setReset] = useState(0);
  const [notice, setNotice] = useState("");
  const [drag, setDrag] = useState<number>();
  const [view, setView] = useState(initialView);
  const watch = useRef<HTMLDivElement>(null);
  function changeView(next: WatchView) {
    setView(next);
    watch.current?.scrollTo(0, 0);
  }
  const inList = list.some((i) => i.key === active.key);
  const rising = (quote?.change ?? 0) >= 0;
  const changeColor = rising ? "rise" : "fall";
  const exchange = exchangeOf(active.segment);
  const preferIntraday =
    (active.segment === "BSECM" && active.kind === "INDEX") ||
    active.segment === "NSECO";
  const mcxIndex = active.segment === "MCXFO" && active.kind === "INDEX";
  const heading = description(active);
  const chartName = active.expiry ? active.symbol + " " + heading : active.name;
  const time = quote?.updated
    ? new Date(quote.updated * 1000).toLocaleTimeString("en-GB", {
        timeZone: "UTC",
      })
    : "";
  const rows = list.map((item) => ({
    item,
    label: description(item),
    sector: sectorFor(item),
    quote: item.unavailable || expired(item) ? undefined : quotes[item.key],
  }));
  // Edit mode always uses the full saved order so drag indices match the workspace.
  const ordered = edit ? rows : visibleRows(rows, view);
  const sectors = [...new Set(rows.map((row) => row.sector))].sort();
  if (view.sector && !sectors.includes(view.sector)) sectors.push(view.sector);
  function update(patch: Partial<Workspace>) {
    app.setWorkspace((old) => (old ? { ...old, ...patch } : old));
  }
  function pick(item: Instrument) {
    // Some exchange feeds only provide intraday history.
    if (
      ((item.segment === "BSECM" && item.kind === "INDEX") ||
        item.segment === "NSECO") &&
      typeof intervals[interval] !== "number"
    )
      update({ active: item, interval: "5m", range: "Today" });
    else update({ active: item });
    setModal(null);
    setDrawer(false);
  }
  function toggle(item: Instrument) {
    const exists = list.some((x) => x.key === item.key);
    if (!exists && list.length >= 49) {
      setNotice("Watchlist limit reached (49).");
      return;
    }
    update({
      list: exists ? list.filter((x) => x.key !== item.key) : [...list, item],
    });
    setNotice(
      item.symbol +
        " · " +
        exchangeOf(item.segment) +
        (exists ? " removed" : " added"),
    );
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= list.length) return;
    const next = [...list];
    next.splice(to, 0, next.splice(from, 1)[0]);
    update({ list: next });
  }
  function setIntervalChoice(value: Interval) {
    update({ interval: value, range: rangeFor(value) });
  }
  function setDateRange(value: RangeName) {
    const next =
      value === "Today"
        ? typeof intervals[interval] === "number"
          ? interval
          : "5m"
        : value === "All"
          ? typeof intervals[interval] === "number"
            ? "1D"
            : interval
          : "1D";
    update({ range: value, interval: next });
    setReset((n) => n + 1);
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2100);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModal("search");
      }
      if (e.key === "Escape" && !modal && !e.defaultPrevented) {
        setExpanded(false);
        setDrawer(false);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal]);
  return (
    <main
      className={
        "terminal " +
        (dark ? "dark" : "light") +
        (expanded ? " expanded" : "") +
        (drawer ? " drawer" : "")
      }
    >
      <header className="top">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          StockView
        </div>
        <button
          className="search"
          onClick={() => setModal("search")}
          aria-label="Search instruments"
        >
          <Search />
          <span>Search instruments</span>
          <kbd>⌘ K</kbd>
        </button>
        <nav className="workspace-nav" aria-label="Workspace">
          {[
            {
              href: "/",
              name: "Price Chart",
              icon: CandlestickChart,
              current: !oiMode,
            },
            {
              href: "/open-interest",
              name: "Open Interest",
              icon: ChartColumn,
              current: oiMode,
            },
          ].map(({ href, name, icon: Icon, current }) => (
            <a
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              onClick={(event) => {
                if (
                  event.ctrlKey ||
                  event.metaKey ||
                  event.altKey ||
                  event.shiftKey ||
                  event.button
                )
                  return;
                event.preventDefault();
                if (!current) window.history.pushState(null, "", href);
              }}
            >
              <Icon aria-hidden />
              {name}
            </a>
          ))}
          <button
            aria-controls="workspace-watchlist"
            onClick={() => {
              if (window.matchMedia("(max-width: 990px)").matches)
                setDrawer(true);
              else setExpanded(!expanded);
            }}
          >
            <List aria-hidden />
            Watchlist
          </button>
        </nav>
        <div className="spacer" />
        <FeedStatus
          {...{ open, delayed, poll }}
          ended={
            expired(active)
              ? "Expired"
              : active.unavailable
                ? "Unavailable"
                : undefined
          }
        />
        <button
          className="icon"
          aria-label="Switch theme"
          onClick={() => {
            localStorage.setItem("sv-theme", dark ? "light" : "dark");
            setDark(!dark);
          }}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
        <button
          className="profile"
          onClick={() => setModal("account")}
          aria-label="Account"
        >
          {user ? (
            <b>{user.email?.slice(0, 2).toUpperCase()}</b>
          ) : (
            <>
              <CircleUserRound />
              <span>{supabase ? "Sign in" : "Local"}</span>
            </>
          )}
        </button>
      </header>
      <div className="body">
        <section className="main-chart">
          <div className="summary">
            <div className="security">
              <Mark item={active} />
              <div className="min-w-0">
                <button
                  className="identifier"
                  onClick={() => setModal("search")}
                >
                  <h1>{active.symbol}</h1>
                  <ChevronDown />
                  <small>
                    {exchange} · {active.kind}
                  </small>
                </button>
                <div className="company" title={chartName}>
                  <span className="mobile-exchange">{exchange} · </span>
                  {chartName}
                </div>
              </div>
              <button
                className={"icon save " + (inList ? "saved" : "")}
                aria-label={
                  inList ? "Remove from watchlist" : "Add to watchlist"
                }
                onClick={() => toggle(active)}
              >
                {inList ? <BookmarkCheck /> : <Bookmark />}
              </button>
            </div>
            <div className="price" aria-live="off">
              <Price
                key={active.key}
                main
                points={points}
                value={quote?.price}
              />
              {quote && (
                <span className={changeColor}>
                  {signed(quote.price - quote.previous)} ({signed(quote.change)}
                  %)
                </span>
              )}
            </div>
          </div>
          {oiMode ? (
            <OpenInterestView
              key={active.key}
              active={active}
              quote={quote}
              display={display}
              setDisplay={setDisplay}
              onSearch={() => setModal("search")}
            />
          ) : (
            <>
              <div className="toolbar">
                <div className="periods">
                  {(Object.keys(intervals) as Interval[]).map((value) => (
                    <button
                      key={value}
                      data-secondary={["3m", "30m", "1W", "1M", "1Y"].includes(
                        value,
                      )}
                      aria-label={"Interval " + value}
                      aria-pressed={interval === value}
                      className={interval === value ? "selected" : ""}
                      onClick={() => setIntervalChoice(value)}
                    >
                      {value}
                    </button>
                  ))}
                  <Popover.Root>
                    <Popover.Trigger
                      className="compact-interval"
                      aria-label="All candle intervals"
                    >
                      {["1m", "5m", "15m", "1h", "1D"].includes(interval)
                        ? "More"
                        : interval}
                      <ChevronDown />
                    </Popover.Trigger>
                    <Popover.Content
                      align="end"
                      sideOffset={8}
                      className="menu interval-menu"
                    >
                      {(Object.keys(intervals) as Interval[]).map((value) => (
                        <Popover.Close
                          key={value}
                          className={interval === value ? "selected" : ""}
                          onClick={() => setIntervalChoice(value)}
                        >
                          {value}
                        </Popover.Close>
                      ))}
                    </Popover.Content>
                  </Popover.Root>
                </div>
                <div className="tools">
                  <Popover.Root>
                    <Popover.Trigger
                      className="indicators"
                      aria-label="Indicators"
                    >
                      <Activity />
                      <span>Indicators</span>
                    </Popover.Trigger>
                    <Popover.Content
                      align="end"
                      sideOffset={9}
                      className="menu"
                    >
                      <label>
                        <input
                          type="checkbox"
                          checked={volume}
                          onChange={(e) => setVolume(e.target.checked)}
                        />
                        Volume
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={average}
                          onChange={(e) => setAverage(e.target.checked)}
                        />
                        20-period moving average
                      </label>
                    </Popover.Content>
                  </Popover.Root>
                  <button
                    className="icon"
                    onClick={() => setReset((n) => n + 1)}
                    title="Reset zoom"
                    aria-label="Reset zoom"
                  >
                    <Expand />
                  </button>
                  <button
                    className="icon desktop"
                    title="Toggle watchlist"
                    aria-label="Toggle watchlist"
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? <Minimize2 /> : <Maximize2 />}
                  </button>
                </div>
              </div>
              {preferIntraday &&
                typeof intervals[interval] !== "number" &&
                bars?.length === 1 && (
                  <div className="limited-history" role="status">
                    Only one bar available from Eureka.{" "}
                    <button
                      className="link"
                      onClick={() => setIntervalChoice("5m")}
                    >
                      View 5-minute chart
                    </button>
                  </div>
                )}
              {bars?.length ? (
                <Chart
                  counts={counts}
                  points={!!points}
                  key={active.key + interval}
                  {...{ bars, interval, range, average, volume, reset, dark }}
                />
              ) : (
                <div className="empty graph">
                  <CandlestickChart />
                  {!bars
                    ? "Loading candles…"
                    : active.unavailable
                      ? "Contract unavailable. Search for another contract."
                      : delayed
                        ? "Chart unavailable"
                        : expired(active)
                          ? "Contract expired"
                          : mcxIndex
                            ? "No candle history from Eureka for this index."
                            : "No candles for this session"}
                  {bars &&
                    !active.unavailable &&
                    !mcxIndex &&
                    interval !== (preferIntraday ? "5m" : "1D") && (
                      <button
                        className="link"
                        onClick={() =>
                          setIntervalChoice(preferIntraday ? "5m" : "1D")
                        }
                      >
                        {preferIntraday
                          ? "View 5-minute chart"
                          : "View daily history"}
                      </button>
                    )}
                </div>
              )}
              <div className="range">
                <span>Range</span>
                {ranges.map((v) => (
                  <button
                    key={v}
                    className={v === range ? "selected" : ""}
                    aria-pressed={v === range}
                    onClick={() => setDateRange(v)}
                  >
                    {v}
                  </button>
                ))}
                <div className="spacer" />
                <small>
                  {time ? "Last quote " + time + " IST" : "IST (UTC+5:30)"}
                </small>
              </div>
              <div className={showInterest ? "stats with-oi" : "stats"}>
                {Object.entries({
                  Open: quote?.open,
                  High: quote?.high,
                  Low: quote?.low,
                  "Prev. close": quote?.previous,
                  Volume: quote?.volume,
                }).map(([label, v]) => (
                  <div key={label}>
                    <small>
                      {label === "Volume" ? "Vol (" + counts.unit + ")" : label}
                    </small>
                    <b>
                      {v == null
                        ? "—"
                        : label === "Volume"
                          ? counts.format(v)
                          : money(v)}
                    </b>
                  </div>
                ))}
                {showInterest && (
                  <InterestStat
                    key={active.key}
                    data={interest[active.key]}
                    contract={chartName}
                    item={contract}
                    display={display}
                  />
                )}
              </div>
            </>
          )}
        </section>
        {drawer && (
          <button
            className="scrim"
            aria-label="Close watchlist"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside id="workspace-watchlist">
          <div className="section-title">
            <h2>Watchlist</h2>
            <span aria-live="polite">
              {ordered.length === list.length
                ? list.length
                : ordered.length + " / " + list.length}
            </span>
            <div className="spacer" />
            <button
              className={"icon " + (edit ? "selected" : "")}
              aria-label="Edit watchlist"
              onClick={() => {
                setEdit(!edit);
                setDrag(undefined);
                watch.current?.scrollTo(0, 0);
              }}
            >
              {edit ? "Done" : <Settings2 />}
            </button>
            <button
              className="add icon"
              aria-label="Add instrument"
              onClick={() => setModal("search")}
            >
              <Plus />
            </button>
            <button
              className="icon mobile"
              aria-label="Close"
              onClick={() => setDrawer(false)}
            >
              <X />
            </button>
          </div>
          {edit ? (
            <div className="columns">
              <span>Symbol</span>
              <span />
              <span>Reorder</span>
            </div>
          ) : (
            <WatchControls
              view={view}
              sectors={sectors}
              onChange={changeView}
            />
          )}
          <div className="watch" ref={watch}>
            {!list.length && (
              <button className="empty" onClick={() => setModal("search")}>
                <Plus />
                Add your first stock
              </button>
            )}
            {list.length > 0 && !ordered.length && (
              <div className="empty watch-no-results">
                No matching instruments
                <button
                  className="link"
                  onClick={() =>
                    changeView({ ...initialView, sort: view.sort })
                  }
                >
                  Clear search and filters
                </button>
              </div>
            )}
            {ordered.map(({ item, quote: q, label }, i) => {
              const oi = interest[item.key];
              const instrument = resolve(item);
              const badge = contractDisplay(instrument, display);
              return (
                <div
                  key={item.key}
                  className={
                    "entry " + (item.key === active.key ? "current" : "")
                  }
                  draggable={edit}
                  onDragStart={() => setDrag(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDragEnd={() => setDrag(undefined)}
                  onDrop={() => {
                    if (drag !== undefined) move(drag, i);
                  }}
                >
                  <button
                    className="watch-row"
                    onClick={() => pick(item)}
                    aria-pressed={item.key === active.key}
                  >
                    <span className="ticker">
                      {edit ? <GripVertical /> : <Mark item={item} />}
                      <span>
                        <b
                          className="watch-symbol"
                          title={
                            item.symbol +
                            " · " +
                            exchangeOf(item.segment) +
                            " · " +
                            label
                          }
                        >
                          <span>{item.symbol}</span>
                          <span className="exchange-tag">
                            {exchangeOf(item.segment)}
                          </span>
                        </b>
                        <small>
                          {expired(item)
                            ? "Expired · " + label
                            : item.unavailable
                              ? "Unavailable · " + label
                              : label}
                        </small>
                      </span>
                    </span>
                    {!edit && (
                      <>
                        <span className="watch-price">
                          <Price
                            value={q?.price}
                            points={
                              item.kind === "INDEX" ||
                              (item.kind === "FUT" &&
                                instrument.indexDerivative)
                            }
                          />
                          {hasOpenInterest(item) &&
                            !expired(item) &&
                            !item.unavailable && (
                              <small
                                title={
                                  oi
                                    ? "Open interest · " +
                                      badge.format(oi.value, true) +
                                      " " +
                                      badge.unit
                                    : "Open interest unavailable"
                                }
                              >
                                OI {badge.format(oi?.value)} {badge.unit}
                              </small>
                            )}
                        </span>
                        <span
                          className={
                            "delta " +
                            (!q || !q.change
                              ? ""
                              : q.change > 0
                                ? "rise"
                                : "fall")
                          }
                        >
                          {q ? signed(q.change) + "%" : "—"}
                        </span>
                      </>
                    )}
                  </button>
                  {edit && (
                    <div className="reorder">
                      <button
                        className="icon"
                        aria-label="Move up"
                        disabled={!i}
                        onClick={() => move(i, i - 1)}
                      >
                        <ChevronUp />
                      </button>
                      <button
                        className="icon"
                        aria-label="Move down"
                        disabled={i === list.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ChevronDown />
                      </button>
                      <button
                        className="icon"
                        aria-label="Remove"
                        onClick={() => toggle(item)}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
      {modal === "search" && (
        <Finder
          list={list}
          toggle={toggle}
          choose={pick}
          close={() => setModal(null)}
        />
      )}
      {modal === "account" && (
        <Account user={user?.email ?? "Local"} close={() => setModal(null)}>
          <div className="display-settings">
            <b>OI and volume</b>
            <DisplayControls {...{ display, setDisplay }} />
          </div>
        </Account>
      )}
      {(notice || app.saveError) && (
        <div className="toast" role="status">
          {app.saveError ? "Couldn’t save workspace" : notice}
        </div>
      )}
    </main>
  );
}
