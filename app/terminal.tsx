"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  preferences,
  contractDisplay,
  countIn,
  formatCount,
  type DisplaySettings,
} from "../lib/display";
import { DisplayControls } from "./display-controls";
import PremiumView from "./premium-view";
import { useAlerts } from "./use-alerts";
import type { Layout } from "../lib/premium";
import { Bell, Radar } from "lucide-react";
import BasketScanner from "./basket-scanner";
import {
  clockLabel,
  pairId,
  savePair,
  shortDate,
  updateMatch,
  type Perspective,
} from "../lib/trading-workspace";
import OpenInterestView from "./open-interest-view";
import type { User } from "@supabase/supabase-js";
import {
  Activity,
  Undo2,
  Redo2,
  Scan,
  PanelRight,
  TableProperties,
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
  Link2,
  Unlink,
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
  type Quote,
  type Workspace,
} from "../lib/market";
import { Account, Finder, Mark } from "./ui";
import {
  remember,
  selectChart,
  toggleChartLink,
  type ChartView,
} from "../lib/chart-selection";
import { optionsUnderlying, useOptionsSelection } from "./use-chart-selection";
import { PremiumShortcuts } from "./premium-shortcuts";
import Chart from "./chart";
import { Indicators, nextStudy } from "./indicators";
import {
  defaults,
  presets,
  type IndicatorSettings,
  type Study,
} from "../lib/indicators";
import { indexBasket } from "../lib/index-volume";
import { useIndexVolume } from "./use-index-volume";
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
      <span className="feed-full">{status}</span>
      <span className="feed-mini">
        {ended ??
          (late
            ? "Delayed"
            : !open
              ? "Closed"
              : poll.pending || !seconds
                ? "Updating"
                : seconds + "s")}
      </span>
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
  const { list } = state;
  const { user } = app;
  const path = usePathname();
  const premiumMode = path === "/straddle";
  const scannerMode = path === "/scanner";
  const optionsMode = premiumMode || path === "/open-interest";
  const oiMode = scannerMode || optionsMode;
  const chartView: ChartView = premiumMode
    ? "straddle"
    : optionsMode
      ? "oi"
      : "price";
  const selection = state.selection;
  const linked = selection?.linked !== false;
  const desired = linked
    ? state.active
    : (selection?.views?.[chartView] ?? state.active);
  const knownOption =
    !linked && selection?.views?.[chartView]
      ? selection.views[chartView]
      : selection?.optionSource === desired.key
        ? selection.optionInstrument
        : undefined;
  const optionChoice = useOptionsSelection(optionsMode, desired, knownOption);
  const fallback = selection?.views?.[chartView] ?? selection?.optionInstrument;
  const fallbackValid =
    fallback && !fallback.unavailable && !expired(fallback)
      ? fallback
      : undefined;
  const active = optionsMode
    ? (optionChoice.item ?? fallbackValid ?? desired)
    : desired;
  const canOpenOptions = Boolean(optionChoice.item || fallbackValid);
  const { interval, range } = state;
  const pair = selection?.premium?.layout;
  const pairTime = selection?.premium?.time;
  const [pairRevision, remountPair] = useState(0);
  // Shared links resolve their explicit instrument inside PremiumView.
  const sharedPair =
    premiumMode &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("symbol");
  const [pairsTab, showPairs] = useState(false);
  // Older workspaces could save both spot and synthetic tracking for one expiry.
  const pairs = useMemo(() => {
    const seen = new Set<string>();
    return (state.savedPairs ?? []).filter(({ instrument, layout }) => {
      const id = pairId(instrument.key, layout);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [state.savedPairs]);
  const perspective = state.perspective ?? "standard";
  const currentPair =
    pair?.symbol === active.symbol &&
    (!pair.instrumentKey || pair.instrumentKey === active.key)
      ? pair
      : undefined;
  const setPair = useCallback(
    (layout: Layout) => {
      app.setWorkspace((old) => {
        if (!old) return old;
        const previous = old.selection?.premium;
        const same =
          previous &&
          previous.layout.instrumentKey === layout.instrumentKey &&
          previous.layout.expiry === layout.expiry;
        return {
          ...old,
          selection: {
            ...old.selection,
            premium: { layout, time: same ? previous.time : undefined },
          },
        };
      });
    },
    [app.setWorkspace],
  );
  const setPairTime = useCallback(
    (time?: number) => {
      app.setWorkspace((old) => {
        const premium = old?.selection?.premium;
        return old && premium && premium.time !== time
          ? {
              ...old,
              selection: { ...old.selection, premium: { ...premium, time } },
            }
          : old;
      });
    },
    [app.setWorkspace],
  );
  useEffect(() => {
    const resolved = optionChoice.item;
    if (!optionsMode || !resolved || knownOption) return;
    app.setWorkspace((previous) => {
      if (!previous) return previous;
      const prior = previous.selection;
      return {
        ...previous,
        selection: {
          ...prior,
          views: { ...prior?.views, [chartView]: resolved },
          optionSource: desired.key,
          optionInstrument: resolved,
          optionsRecent: remember(prior?.optionsRecent, resolved),
        },
      };
    });
  }, [
    app.setWorkspace,
    optionsMode,
    optionChoice.item,
    knownOption,
    chartView,
    desired.key,
  ]);
  const { alerts, notify, popup, setPopup, mute, setMute, sound, clear } =
    useAlerts(user?.id ?? "local");
  const [bell, setBell] = useState(false);
  const [liveSpot, setLiveSpot] = useState<{ key: string; quote: Quote }>();
  const recordSpot = useCallback(
    (quote?: Quote) => {
      setLiveSpot(quote ? { key: active.key, quote } : undefined);
    },
    [active.key],
  );
  const premiumSpot =
    premiumMode && liveSpot?.key === active.key ? liveSpot.quote : undefined;
  const {
    quote: generalQuote,
    quotes,
    interest,
    bars,
    open,
    delayed,
    poll,
    resolve,
  } = usePrices({ ...state, active }, !oiMode, Boolean(premiumSpot));
  const quote = premiumSpot ?? generalQuote;
  const display = preferences(state.display);
  const setDisplay = (display: DisplaySettings) => update({ display });
  const contract = resolve(active);
  const points =
    active.kind === "INDEX" ||
    (active.kind === "FUT" && contract.indexDerivative);
  const counts = contractDisplay(contract, display);
  const showInterest =
    hasOpenInterest(active) && !active.unavailable && !expired(active);
  const [modal, setModal] = useState<
    "search" | "account" | "indicators" | null
  >(null);
  const [expanded, setExpanded] = useState(false);
  const hideWatchlist = premiumMode
    ? selection?.watchlistOpen !== true
    : expanded;
  const [searchContext, setSearchContext] = useState<{
    query?: string;
    membership?: boolean;
  }>();
  const searchAnchor = useRef<HTMLElement | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  function openSearch(query?: string, membership = false) {
    const anchor = document.activeElement;
    searchAnchor.current =
      anchor instanceof HTMLElement && anchor !== document.body
        ? anchor
        : searchButton.current;
    setSearchContext({ query, membership });
    setModal("search");
  }
  const pendingPick = useRef<AbortController | null>(null);
  useEffect(() => () => pendingPick.current?.abort(), [path]);
  const [drawer, setDrawer] = useState(false);
  const [edit, setEdit] = useState(false);
  const [dark, setDark] = useState(
    () => localStorage.getItem("sv-theme") !== "light",
  );
  const indicators = state.indicators ?? defaults;
  const [editId, setEditId] = useState<string>();
  const [preview, setPreview] = useState<Study>();
  const settings = preview
    ? {
        ...indicators,
        studies: indicators.studies.map((s) =>
          s.id === preview.id ? preview : s,
        ),
      }
    : indicators;
  const indexVolume = useIndexVolume(
    active,
    interval,
    oiMode ? undefined : bars,
    settings.studies,
    quote?.updated,
  );
  const [section, setSection] = useState("Library");
  const [focus, setFocus] = useState(false);
  const [dataWindow, setDataWindow] = useState(false);
  const [width, setWidth] = useState<number>();
  const undo = useRef<IndicatorSettings[]>([]),
    redo = useRef<IndicatorSettings[]>([]);
  function changeIndicators(next: IndicatorSettings) {
    undo.current = [...undo.current.slice(-29), indicators];
    redo.current = [];
    update({ indicators: next });
  }
  function travel(back: boolean) {
    const [src, dst] = back ? [undo, redo] : [redo, undo];
    const next = src.current.pop();
    if (next) {
      dst.current.push(indicators);
      update({ indicators: next });
    }
  }
  function toggleFocus() {
    setFocus(!focus);
    if (focus && document.fullscreenElement) void document.exitFullscreen();
    if (!focus && !document.fullscreenElement)
      void document.documentElement.requestFullscreen?.().catch(() => {});
  }
  useEffect(() => {
    function sync() {
      if (!document.fullscreenElement) setFocus(false);
    }
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  function openIndicators(id?: string, view = "Library") {
    setSection(view);
    setEditId(id);
    setModal("indicators");
  }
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
    quote:
      item.unavailable || expired(item)
        ? undefined
        : item.key === active.key && premiumSpot
          ? premiumSpot
          : quotes[item.key],
  }));
  // Edit mode always uses the full saved order so drag indices match the workspace.
  const ordered = edit ? rows : visibleRows(rows, view);
  const sectors = [...new Set(rows.map((row) => row.sector))].sort();
  if (view.sector && !sectors.includes(view.sector)) sectors.push(view.sector);
  function update(patch: Partial<Workspace>) {
    app.setWorkspace((old) => (old ? { ...old, ...patch } : old));
  }
  function pick(item: Instrument, target = chartView, ready = false) {
    pendingPick.current?.abort();
    if (target !== "price" && !ready) {
      const request = new AbortController();
      pendingPick.current = request;
      optionsUnderlying(item, request.signal)
        .then((underlying) => {
          if (request.signal.aborted) return;
          if (underlying) pick(underlying, target, true);
          else setNotice(item.symbol + " has no eligible option pair.");
        })
        .catch(() => {
          if (!request.signal.aborted)
            setNotice("Unable to check options for " + item.symbol + ".");
        });
      return;
    }
    app.setWorkspace((old) => {
      if (!old) return old;
      const selected = selectChart(old, target, item, target !== "price");
      const intradayOnly =
        (item.segment === "BSECM" && item.kind === "INDEX") ||
        item.segment === "NSECO";
      return target === "price" &&
        intradayOnly &&
        typeof intervals[old.interval] !== "number"
        ? { ...selected, interval: "5m", range: "Today" }
        : selected;
    });
    setModal(null);
    setDrawer(false);
    if (scannerMode && target === "straddle")
      window.history.pushState(null, "", "/straddle");
  }
  function openPair(item: Instrument, layout: Layout, minute?: number) {
    pendingPick.current?.abort();
    app.setWorkspace((old) => {
      if (!old) return old;
      const selected = selectChart(old, "straddle", item, true);
      return {
        ...selected,
        selection: {
          ...selected.selection,
          premium: {
            layout: { ...layout, instrumentKey: item.key },
            time: minute,
          },
        },
      };
    });
    setModal(null);
    setDrawer(false);
    remountPair((n) => n + 1);
    if (!premiumMode) window.history.pushState(null, "", "/straddle");
  }
  function favourite(item: Instrument) {
    app.setWorkspace((old) => {
      if (!old) return old;
      const favourites = old.selection?.favourites ?? [];
      return {
        ...old,
        selection: {
          ...old.selection,
          favourites: favourites.some((i) => i.key === item.key)
            ? favourites.filter((i) => i.key !== item.key)
            : [...favourites, item],
        },
      };
    });
  }
  function changeLink() {
    app.setWorkspace((old) =>
      old ? toggleChartLink(old, chartView, active) : old,
    );
    if (!linked)
      setNotice(
        "Price Chart, Open Interest and Straddle are linked to " +
          active.symbol +
          ".",
      );
  }
  const recordMatch = useCallback(
    (layout: Layout, minute: number) => {
      app.setWorkspace((previous) => {
        if (!previous?.savedPairs) return previous;
        const savedPairs = updateMatch(
          previous.savedPairs,
          active.key,
          layout,
          minute,
        );
        return savedPairs === previous.savedPairs
          ? previous
          : { ...previous, savedPairs };
      });
    },
    [app.setWorkspace, active.key],
  );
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
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        target?.isContentEditable ||
        target?.closest(
          "input, textarea, select, [role='dialog'], [role='menu']",
        ) ||
        document.querySelector("[role='dialog'][data-state='open']")
      )
        return;
      if (
        !modal &&
        !e.altKey &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        openSearch();
        return;
      }
      if (
        !modal &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        /^[a-z0-9]$/i.test(e.key)
      ) {
        e.preventDefault();
        openSearch(e.key);
        return;
      }
      if (e.key === "Escape" && !modal) {
        setFocus(false);
        setDataWindow(false);
        if (premiumMode)
          app.setWorkspace((old) =>
            old
              ? {
                  ...old,
                  selection: { ...old.selection, watchlistOpen: false },
                }
              : old,
          );
        else setExpanded(false);
        setDrawer(false);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, premiumMode, app.setWorkspace]);
  return (
    <main
      className={
        "terminal " +
        (dark ? "dark" : "light") +
        (hideWatchlist ? " expanded" : "") +
        (drawer ? " drawer" : "") +
        (oiMode ? "" : " price-workspace" + (focus ? " focus-chart" : ""))
      }
    >
      <header className="top">
        <div className="brand">
          <img src="/icon.svg" alt="" />
          StockView
        </div>
        <button
          ref={searchButton}
          className="search"
          onClick={() => openSearch()}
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
              current: path === "/open-interest",
            },
            {
              href: "/straddle",
              name: "Straddle",
              icon: Activity,
              current: premiumMode,
            },
            {
              href: "/scanner",
              name: "Scanner",
              icon: Radar,
              current: scannerMode,
            },
          ].map(({ href, name, icon: Icon, current }) => (
            <a
              key={href}
              href={href}
              aria-label={name}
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
              <span className="nav-wide">{name}</span>
              <span aria-hidden className="nav-compact">
                {href === "/"
                  ? "Price"
                  : href === "/open-interest"
                    ? "OI"
                    : name}
              </span>
            </a>
          ))}
          <button
            aria-controls="workspace-watchlist"
            onClick={() => {
              if (window.matchMedia("(max-width: 990px)").matches)
                setDrawer(true);
              else if (premiumMode)
                update({
                  selection: { ...selection, watchlistOpen: hideWatchlist },
                });
              else setExpanded(!expanded);
            }}
          >
            <List aria-hidden />
            Watchlist
          </button>
        </nav>
        <div className="spacer" />
        <button
          className="icon"
          aria-label="Alert history"
          onClick={() => {
            setBell(!bell);
            setPopup("");
          }}
        >
          <Bell />
          {alerts.length > 0 && (
            <sup className="alert-count">{alerts.length}</sup>
          )}
        </button>
        {(bell || popup) && (
          <aside className="alert-log">
            <button
              onClick={() => {
                setBell(false);
                setPopup("");
              }}
            >
              Close
            </button>
            {bell ? (
              <>
                <button onClick={() => setMute(!mute)}>
                  {mute ? "Unmute" : "Mute"}
                </button>
                <button onClick={sound}>Test sound</button>
                <button onClick={clear}>Clear</button>
                <p>Foreground only · IST</p>
                {alerts.map((a, i) => (
                  <p key={i}>
                    {new Date(a.time * 1000)
                      .toISOString()
                      .slice(0, 16)
                      .replace("T", " ")}{" "}
                    · {a.message}
                  </p>
                ))}
              </>
            ) : (
              popup
            )}
          </aside>
        )}
        {!premiumMode && (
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
        )}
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
      {premiumMode && (
        <PremiumShortcuts
          {...{ active, perspective }}
          favourites={selection?.favourites ?? []}
          onFavourite={favourite}
          items={[
            ...(selection?.favourites ?? []),
            ...(selection?.optionsRecent ?? []),
          ]}
          collapsed={selection?.shortcutsCollapsed === true}
          onCollapse={() =>
            update({
              selection: {
                ...selection,
                shortcutsCollapsed: !selection?.shortcutsCollapsed,
              },
            })
          }
          onSelect={(item) =>
            pick(
              item,
              "straddle",
              (selection?.optionsRecent ?? []).some((i) => i.key === item.key),
            )
          }
          onSearch={() => openSearch()}
        />
      )}
      <div
        className="body"
        style={
          {
            "--watch-width":
              (width ?? indicators.watchWidth)
                ? (width ?? indicators.watchWidth) + "px"
                : undefined,
          } as React.CSSProperties
        }
      >
        <section className="main-chart">
          <BasketScanner
            visible={scannerMode}
            baskets={state.baskets ?? []}
            save={(baskets) => update({ baskets })}
            open={openPair}
            notify={notify}
            perspective={perspective}
          />
          {!scannerMode && (
            <div className="summary">
              <div className="security">
                <Mark item={active} />
                <div className="min-w-0">
                  <button
                    className="identifier chart-instrument-trigger"
                    aria-label={"Search instruments · " + active.symbol}
                    aria-haspopup="dialog"
                    onClick={() => openSearch()}
                  >
                    <Search aria-hidden />
                    <h1>{active.symbol}</h1>
                    <ChevronDown />
                    <small>
                      {exchange} · {active.kind}
                    </small>
                  </button>
                  <div className="company" title={chartName}>
                    <span className="mobile-exchange">{exchange} · </span>
                    <span className={oiMode && time ? "quote-name" : ""}>
                      {chartName}
                    </span>
                    {oiMode && time
                      ? " · Quote " + time.slice(0, 5) + " IST"
                      : ""}
                  </div>
                </div>
                <button
                  className="chart-link icon"
                  type="button"
                  aria-pressed={linked}
                  title={
                    linked
                      ? "Linked views · click to unlink"
                      : "Independent views · click to link using this instrument"
                  }
                  aria-label={
                    linked ? "Chart views linked" : "Chart views independent"
                  }
                  onClick={changeLink}
                >
                  {linked ? <Link2 /> : <Unlink />}
                  <span>{linked ? "Linked" : "Independent"}</span>
                </button>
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
                    {signed(quote.price - quote.previous)} (
                    {signed(quote.change)}
                    %)
                  </span>
                )}
              </div>
            </div>
          )}
          {optionsMode &&
            !optionChoice.loading &&
            active.key !== desired.key &&
            !optionChoice.item &&
            fallbackValid && (
              <p className="chart-selection-status" role="status">
                {optionChoice.failed
                  ? "Couldn’t check contracts for "
                  : "No eligible options for "}
                {desired.symbol}. Showing {active.symbol}.
                {optionChoice.failed && (
                  <button onClick={optionChoice.retry}>Retry</button>
                )}
              </p>
            )}
          {scannerMode ? null : optionsMode &&
            (!canOpenOptions || optionChoice.loading) &&
            !sharedPair ? (
            <div className="empty chart-selection-status" role="status">
              {optionChoice.loading
                ? "Checking eligible options for " + desired.symbol + "…"
                : optionChoice.failed
                  ? "Couldn’t check options for " + desired.symbol + "."
                  : "No eligible option pair for " + desired.symbol + "."}
              {optionChoice.failed && (
                <button onClick={optionChoice.retry}>Retry</button>
              )}
              <button onClick={() => openSearch()}>Choose instrument</button>
            </div>
          ) : premiumMode ? (
            <PremiumView
              user={user?.id ?? "local"}
              key={active.key + ":" + pairRevision}
              active={active}
              onLiveSpot={recordSpot}
              savedPairs={pairs}
              pairDefaults={pair}
              dark={dark}
              onSearch={() => openSearch()}
              display={display}
              perspective={perspective}
              onWatch={(layout: Layout, matched?: number) => {
                update({
                  savedPairs: savePair(pairs, active, layout, matched),
                });
                showPairs(true);
                setNotice(active.symbol + " · Pair saved to watchlist");
              }}
              onMatched={recordMatch}
              pair={currentPair}
              setPair={setPair}
              time={currentPair ? pairTime : undefined}
              setTime={setPairTime}
              pick={(item) => pick(item, "straddle", true)}
              layouts={state.layouts ?? {}}
              save={(layouts) => update({ layouts })}
              notify={notify}
            />
          ) : oiMode ? (
            <OpenInterestView
              initialExpiry={
                (linked ? currentPair?.expiry : undefined) ??
                (selection?.oi?.instrumentKey === active.key
                  ? selection.oi.expiry
                  : undefined)
              }
              initialTime={
                linked && currentPair
                  ? pairTime
                  : selection?.oi?.instrumentKey === active.key
                    ? selection.oi.time
                    : undefined
              }
              onContext={(expiry, time) =>
                app.setWorkspace((old) => {
                  const before = old?.selection?.oi;
                  return old &&
                    (before?.instrumentKey !== active.key ||
                      before.expiry !== expiry ||
                      before.time !== time)
                    ? {
                        ...old,
                        selection: {
                          ...old.selection,
                          oi: { instrumentKey: active.key, expiry, time },
                        },
                      }
                    : old;
                })
              }
              onPair={(expiry, strike, time) =>
                openPair(
                  active,
                  {
                    symbol: active.symbol,
                    expiry,
                    call: strike,
                    put: strike,
                    follow: false,
                    interval: 1,
                    candles: false,
                    overlay: "spot",
                    compare: "",
                  },
                  time,
                )
              }
              key={active.key}
              active={active}
              quote={quote}
              display={display}
              setDisplay={setDisplay}
              onSearch={() => openSearch()}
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
                  <button
                    className="indicators"
                    aria-label="Indicators"
                    onClick={() => openIndicators()}
                  >
                    <Activity />
                    <span>Indicators</span>
                  </button>
                  <Popover.Root>
                    <Popover.Trigger
                      className="quick-studies"
                      aria-label="Indicator shortcuts"
                    >
                      <ChevronDown />
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        className="menu study-menu"
                        align="end"
                        sideOffset={8}
                        collisionPadding={8}
                      >
                        <Popover.Close
                          onClick={() => openIndicators(undefined, "On chart")}
                        >
                          On chart ({indicators.studies.length})
                        </Popover.Close>
                        <Popover.Close
                          onClick={() => openIndicators(undefined, "Templates")}
                        >
                          Manage templates
                        </Popover.Close>
                        <Popover.Close
                          onClick={() => setDataWindow(!dataWindow)}
                        >
                          <TableProperties /> {dataWindow ? "Close" : "Open"}{" "}
                          data window
                        </Popover.Close>
                        <div className="menu-pair">
                          <Popover.Close
                            disabled={!undo.current.length}
                            onClick={() => travel(true)}
                          >
                            <Undo2 /> Undo
                          </Popover.Close>
                          <Popover.Close
                            disabled={!redo.current.length}
                            onClick={() => travel(false)}
                          >
                            <Redo2 /> Redo
                          </Popover.Close>
                        </div>
                        <Popover.Close
                          disabled={!indicators.studies.length}
                          onClick={() =>
                            changeIndicators({
                              ...indicators,
                              studies: indicators.studies.map((s) => ({
                                ...s,
                                hidden: indicators.studies.some(
                                  (i) => !i.hidden,
                                ),
                              })),
                            })
                          }
                        >
                          {indicators.studies.some((i) => !i.hidden)
                            ? "Hide all"
                            : "Show all"}
                        </Popover.Close>
                        <Popover.Close
                          disabled={!indicators.studies.length}
                          onClick={() =>
                            changeIndicators({
                              ...indicators,
                              studies: [],
                              sizes: undefined,
                            })
                          }
                        >
                          Remove all indicators
                        </Popover.Close>
                        <Popover.Close
                          onClick={() =>
                            changeIndicators({
                              ...indicators,
                              sizes: undefined,
                              watchWidth: undefined,
                            })
                          }
                        >
                          Reset pane sizes
                        </Popover.Close>
                        <Popover.Close onClick={toggleFocus}>
                          {focus ? "Exit focus mode" : "Focus mode"}
                        </Popover.Close>
                        {!!indicators.favourites.length && (
                          <small>Favourites</small>
                        )}
                        {indicators.favourites.map((kind) => (
                          <Popover.Close
                            key={kind}
                            onClick={() =>
                              changeIndicators({
                                ...indicators,
                                studies: [
                                  ...indicators.studies,
                                  nextStudy(kind, indicators.studies),
                                ],
                              })
                            }
                          >
                            <Plus /> {kind}
                          </Popover.Close>
                        ))}
                        <small>Apply template</small>
                        {[...indicators.templates, ...presets].map((t) => (
                          <Popover.Close
                            key={t.name}
                            onClick={() =>
                              changeIndicators({
                                ...indicators,
                                studies: t.studies,
                                sizes: undefined,
                              })
                            }
                          >
                            {t.name}
                          </Popover.Close>
                        ))}
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                  <button
                    className="icon pane-tool"
                    aria-label="Undo indicator change"
                    title="Undo"
                    disabled={!undo.current.length}
                    onClick={() => travel(true)}
                  >
                    <Undo2 />
                  </button>
                  <button
                    className="icon pane-tool"
                    aria-label="Redo indicator change"
                    title="Redo"
                    disabled={!redo.current.length}
                    onClick={() => travel(false)}
                  >
                    <Redo2 />
                  </button>
                  <button
                    className="icon pane-tool"
                    title="Data window"
                    aria-label="Data window"
                    aria-pressed={dataWindow}
                    onClick={() => setDataWindow(!dataWindow)}
                  >
                    <TableProperties />
                  </button>
                  <button
                    className="icon"
                    onClick={() => setReset((n) => n + 1)}
                    title="Reset zoom"
                    aria-label="Reset zoom"
                  >
                    <Expand />
                  </button>
                  <button
                    className="icon focus-toggle"
                    title={focus ? "Exit focus mode" : "Focus mode"}
                    onClick={toggleFocus}
                  >
                    {focus ? <Minimize2 /> : <Scan />}
                  </button>
                  <button
                    className="icon desktop watch-toggle"
                    title="Toggle watchlist"
                    aria-label="Toggle watchlist"
                    onClick={() => setExpanded(!expanded)}
                  >
                    <PanelRight />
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
                  settings={settings}
                  watchlist={list}
                  drawings={state.chartDrawings?.[active.key]}
                  changeDrawings={(drawings) =>
                    update({
                      chartDrawings: {
                        ...state.chartDrawings,
                        [active.key]: drawings,
                      },
                    })
                  }
                  alertRules={state.chartAlerts?.[active.key]}
                  changeAlertRules={(rules) =>
                    update({
                      chartAlerts: {
                        ...state.chartAlerts,
                        [active.key]: rules,
                      },
                    })
                  }
                  notifyAlert={notify}
                  indexVolume={indexVolume}
                  change={changeIndicators}
                  templates={() => openIndicators(undefined, "Templates")}
                  dataWindow={dataWindow}
                  closeData={() => setDataWindow(false)}
                  onEdit={openIndicators}
                  {...{ bars, interval, range, active, reset, dark }}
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
                <button
                  className="stats-toggle"
                  title={
                    indicators.compact ? "Show statistics" : "Hide statistics"
                  }
                  onClick={() =>
                    changeIndicators({
                      ...indicators,
                      compact: !indicators.compact,
                    })
                  }
                >
                  {indicators.compact ? <ChevronUp /> : <ChevronDown />}
                </button>
              </div>
              {!indicators.compact && (
                <div className={showInterest ? "stats with-oi" : "stats"}>
                  {Object.entries({
                    Open: quote?.open,
                    High: quote?.high,
                    Low: quote?.low,
                    "Prev. close": quote?.previous,
                    Volume: indexVolume
                      ? indexVolume.shares
                      : active.kind === "INDEX" &&
                          !(quote?.volume && quote.volume > 0)
                        ? undefined
                        : quote?.volume,
                  }).map(([label, v]) => (
                    <div
                      key={label}
                      title={
                        label === "Volume" && indexVolume?.sessionTime
                          ? "Constituent shares as of " +
                            indexVolume.sessionTime
                          : undefined
                      }
                    >
                      <small>
                        {label === "Volume"
                          ? indexVolume
                            ? "Session (shares)"
                            : "Vol (" + counts.unit + ")"
                          : label}
                      </small>
                      <b>
                        {v == null || !Number.isFinite(v)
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
              )}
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
          {!oiMode && (
            <div
              className="watch-resize"
              title="Drag to resize watchlist"
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  setWidth(
                    Math.max(
                      300,
                      Math.min(
                        window.innerWidth - 660,
                        window.innerWidth - e.clientX,
                        560,
                      ),
                    ),
                  );
              }}
              onPointerCancel={() => setWidth(undefined)}
              onPointerUp={() => {
                if (width)
                  changeIndicators({ ...indicators, watchWidth: width });
                setWidth(undefined);
              }}
            />
          )}
          <div className="section-title">
            <h2>Watchlist</h2>
            <span aria-live="polite">
              {pairsTab
                ? pairs.length
                : ordered.length === list.length
                  ? list.length
                  : ordered.length + " / " + list.length}
            </span>
            <div className="spacer" />
            {!pairsTab && (
              <>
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
                  onClick={() => openSearch(undefined, true)}
                >
                  <Plus />
                </button>
              </>
            )}
            <button
              className="icon mobile"
              aria-label="Close"
              onClick={() => setDrawer(false)}
            >
              <X />
            </button>
          </div>
          <div className="watch-tabs">
            <button aria-pressed={!pairsTab} onClick={() => showPairs(false)}>
              Instruments
            </button>
            <button aria-pressed={pairsTab} onClick={() => showPairs(true)}>
              Pairs · {pairs.length}
            </button>
          </div>
          {pairsTab ? (
            <div className="watch pair-list">
              {!pairs.length && (
                <div className="empty">
                  Save a fixed or ATM pair from Straddle.
                </div>
              )}
              {pairs.map(({ instrument: i, layout: l, matched }) => {
                const ended = expired({ ...i, expiry: l.expiry }) || expired(i);
                const id = pairId(i.key, l);
                return (
                  <div key={id} className="watch-pair">
                    <button disabled={ended} onClick={() => openPair(i, l)}>
                      <b>
                        {i.symbol} ·{" "}
                        {l.follow
                          ? "Synthetic ATM"
                          : l.call === l.put
                            ? l.call.toLocaleString("en-IN")
                            : l.call + " CE / " + l.put + " PE"}
                      </b>
                      <span>
                        {exchangeOf(i.segment)} · {shortDate(l.expiry)} ·{" "}
                        {ended ? "Expired" : l.follow ? "Dynamic" : "Fixed"}
                      </span>
                      <small>
                        {matched
                          ? "Last match · " +
                            shortDate(
                              new Date(matched * 1000)
                                .toISOString()
                                .slice(0, 10),
                            ) +
                            " " +
                            clockLabel(matched) +
                            " IST"
                          : "No matched close yet"}
                      </small>
                    </button>
                    <button
                      className="icon"
                      aria-label={"Remove " + i.symbol + " pair"}
                      onClick={() =>
                        update({
                          savedPairs: pairs.filter(
                            (p) => pairId(p.instrument.key, p.layout) !== id,
                          ),
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <>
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
                  <button
                    className="empty"
                    onClick={() => openSearch(undefined, true)}
                  >
                    <Plus />
                    Add your first instrument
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
                        onClick={() => {
                          pick(item, scannerMode ? "straddle" : chartView);
                        }}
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
            </>
          )}
        </aside>
      </div>
      {modal === "indicators" && (
        <Indicators
          instrument={active.key}
          settings={indicators}
          change={changeIndicators}
          initialView={section}
          preview={setPreview}
          index={active.kind === "INDEX"}
          canUseFutures={!!indexBasket(active)}
          close={() => setModal(null)}
          editId={editId}
          bars={bars ?? []}
        />
      )}
      {modal === "search" && (
        <Finder
          list={list}
          toggle={toggle}
          options={oiMode && !searchContext?.membership}
          initialQuery={searchContext?.query}
          membership={searchContext?.membership}
          anchor={searchAnchor.current}
          recent={
            oiMode && !searchContext?.membership
              ? selection?.optionsRecent
              : selection?.recent
          }
          favourites={selection?.favourites ?? []}
          onFavourite={favourite}
          quotes={quotes}
          chooseLocal={(item) => {
            if (searchContext?.membership) toggle(item);
            else
              pick(
                item,
                scannerMode ? "straddle" : chartView,
                (selection?.optionsRecent ?? []).some(
                  (i) => i.key === item.key,
                ),
              );
          }}
          choose={(item) => {
            if (searchContext?.membership) {
              toggle(item);
              return;
            }
            pick(item, scannerMode ? "straddle" : chartView, oiMode);
          }}
          close={() => setModal(null)}
        />
      )}
      {modal === "account" && (
        <Account user={user?.email ?? "Local"} close={() => setModal(null)}>
          <label className="perspective-choice">
            Premium colours
            <select
              value={perspective}
              onChange={(e) =>
                update({ perspective: e.target.value as Perspective })
              }
            >
              <option value="standard">Standard · rises green</option>
              <option value="buyer">Buyer · rises green</option>
              <option value="seller">Seller · falls green</option>
            </select>
          </label>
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
