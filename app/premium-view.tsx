import { pairId, type SavedPair } from "../lib/trading-workspace";
import { loadSynthetic, useATMReference } from "./atm-reference";
import { useLivePair } from "./use-live-pair";
import { StrikeTable } from "./strike-table";
import { averagePremium } from "../lib/premium-chart";
import { LiveAlerts, stamp } from "./live-alerts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  LockKeyhole,
  Maximize,
  Minimize,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Dialog } from "radix-ui";
import type { IRange, Time } from "lightweight-charts";
import { market } from "../lib/account";
import {
  commodity,
  derivativesFor,
  nowIST,
  startDay,
  tradingHours,
  money,
  type Instrument,
  type Quote,
} from "../lib/market";
import {
  countIn,
  formatCount,
  preferences,
  validLot,
  type DisplaySettings,
} from "../lib/display";
import type { Expiry } from "../lib/option-chain";
import {
  atm,
  premiumIntervals,
  parsePremiumInterval,
  freshQuote,
  eligible,
  fixedATM,
  same,
  movement,
  type Layout,
  type Sample,
} from "../lib/premium";
import {
  clock,
  fmt,
  moveTone,
  overlayChoices,
  overlays,
  PremiumPlot,
  shortDate,
  signed,
  type Perspective,
} from "./premium-plot";
import { dateOf, usePremium } from "./use-premium";
import MarketContext, { type EventItem } from "./market-context";
import DecayHistory from "./decay-history";

type Props = {
  user: string;
  savedPairs?: SavedPair[];
  pairDefaults?: Pick<Layout, "interval" | "candles" | "overlay" | "studies">;
  onLiveSpot?: (quote?: Quote) => void;
  time?: number;
  setTime: (t?: number) => void;
  active: Instrument;
  pair?: Layout;
  setPair: (pair: Layout) => void;
  pick: (i: Instrument) => void;
  layouts: Record<string, Layout>;
  save: (next: Record<string, Layout>) => void;
  notify: (id: string, message: string, t: number, audible?: boolean) => void;
  dark?: boolean;
  display?: DisplaySettings;
  onSearch: () => void;
  perspective: Perspective;
  onWatch: (layout: Layout, time?: number) => void;
  onMatched: (layout: Layout, time: number) => void;
};

const dayIntervals = premiumIntervals;
const dayLength = 86400;
const dte = (expiry: string) =>
  (Date.parse(expiry) / 1000 - startDay(nowIST())) / dayLength;
const strikeFormat = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 4,
});

function shared(): Layout | undefined {
  const q = new URLSearchParams(location.search);
  const symbol = q.get("symbol"),
    expiry = q.get("expiry"),
    overlay = q.get("overlay") || "none";
  if (
    !symbol ||
    !expiry ||
    !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
    !Object.hasOwn(overlays, overlay)
  )
    return;
  const panel = q.get("panel");
  const call = Number(q.get("call")),
    put = Number(q.get("put"));
  if (!(call > 0 && put > 0 && Number.isFinite(call + put))) return;
  const key = q.get("instrumentKey");
  return {
    symbol,
    expiry,
    overlay,
    call,
    put,
    instrumentKey:
      key && /^(NSECM|NSEFO|NSECO|BSECM|BSEFO|MCXFO)-\d{1,12}$/.test(key)
        ? key
        : undefined,
    panel: panel === "spot" || panel === "oi" ? panel : "premium",
    studies: q
      .get("studies")
      ?.split(",")
      .filter((k) => Object.hasOwn(overlays, k))
      .join(","),
    secondInterval: parsePremiumInterval(q.get("secondInterval")),
    compare: q.get("compare") || "",
    follow: q.get("follow") === "true",
    candles: q.get("candles") === "true",
    interval: parsePremiumInterval(q.get("interval")) ?? 1,
  };
}

function defaultPair(
  active: Instrument,
  expiry: string,
  strike: number,
): Layout {
  return {
    symbol: active.symbol,
    instrumentKey: active.key,
    expiry,
    call: strike,
    put: strike,
    interval: 1,
    follow: false,
    overlay: "none",
    candles: false,
    compare: "",
  };
}

function Settings({
  trigger,
  title,
  children,
}: {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="premium-settings-overlay" />
        <Dialog.Content
          className="premium-settings"
          aria-describedby={undefined}
        >
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close settings">
              <X size={18} />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function PremiumView(props: Props) {
  const defaults = props.pairDefaults
    ? {
        interval: props.pairDefaults.interval,
        candles: props.pairDefaults.candles,
        overlay: props.pairDefaults.overlay,
        studies: props.pairDefaults.studies,
      }
    : {};
  const { active, pair, pick, setPair, setTime, onSearch } = props;
  const [events, setEvents] = useState<EventItem[]>([]);
  const [chainResult, setChainResult] = useState<{
    key: string;
    dates?: Expiry[];
    failed?: boolean;
  }>();
  const [selection, choose] = useState<string>();
  const [reference, setReference] = useState<{
    request: string;
    price?: number;
  }>();
  const [attempt, setAttempt] = useState(0);
  const [linkError, setLinkError] = useState(false);
  const today = dateOf(nowIST());

  useEffect(() => {
    const config = shared();
    if (!config) return;
    const controller = new AbortController();
    async function apply(link: Layout) {
      const direct = link.instrumentKey
        ? active.key === link.instrumentKey
        : active.symbol === link.symbol;
      const target = direct
        ? active
        : (
            await market<Instrument[]>(
              "search",
              { q: link.symbol, options: "1" },
              controller.signal,
            )
          ).find((item) =>
            link.instrumentKey
              ? item.key === link.instrumentKey
              : item.symbol === link.symbol,
          );
      if (controller.signal.aborted) return;
      if (!target) {
        setLinkError(true);
        return;
      }
      history.replaceState(null, "", "/straddle");
      setTime(undefined);
      if (target.key !== active.key) pick(target);
      setPair({ ...link, instrumentKey: target.key });
    }
    apply(config).catch(() => {
      if (!controller.signal.aborted) setLinkError(true);
    });
    return () => controller.abort();
  }, [active.key, attempt]);

  const requestKey = [active.key, today, attempt].join("/");
  useEffect(() => {
    const controller = new AbortController();
    market<Expiry[]>(
      "chain",
      {
        key: active.key,
        symbol: active.symbol,
        segment: derivativesFor(active.segment),
      },
      controller.signal,
    )
      .then((dates) => {
        if (!controller.signal.aborted)
          setChainResult({ key: requestKey, dates });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setChainResult({ key: requestKey, failed: true });
      });
    return () => controller.abort();
  }, [requestKey, active.key, active.symbol, active.segment]);

  const result = chainResult?.key === requestKey ? chainResult : undefined;
  const dates = result?.dates;
  const expiry =
    selection ??
    pair?.expiry ??
    dates?.find((d) => d.date >= today && eligible(d).length)?.date ??
    dates?.[0]?.date;
  const chain = dates?.find((d) => d.date === expiry);
  const referenceId = chain?.spot ?? chain?.future;
  const referenceRequest = [requestKey, expiry, referenceId].join("/");
  const layout = chain && pair?.expiry === chain.date ? pair : undefined;
  useEffect(() => {
    if (!chain || !referenceId || layout) return;
    const controller = new AbortController();
    market<Record<string, Quote>>(
      "quotes",
      { ids: referenceId },
      controller.signal,
    )
      .then((quotes) =>
        loadSynthetic(
          chain,
          quotes[referenceId],
          active.segment,
          controller.signal,
        ),
      )
      .then((price) => {
        if (!controller.signal.aborted)
          setReference({ request: referenceRequest, price });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setReference({ request: referenceRequest });
      });
    return () => controller.abort();
  }, [chain, referenceId, referenceRequest, layout, active.segment]);
  const waitingReference =
    !!referenceId && reference?.request !== referenceRequest;
  const atmPair =
    chain && reference?.request === referenceRequest
      ? fixedATM(chain, reference?.price, active.symbol)
      : undefined;
  // Store the initial ATM selection once. Price refreshes and replays never move a fixed pair.
  useEffect(() => {
    if (layout || !atmPair) return;
    choose(undefined);
    setPair({
      ...atmPair,
      instrumentKey: active.key,
      overlay: "none",
      ...defaults,
    });
  }, [layout, atmPair?.expiry, atmPair?.call, active.key, setPair]);
  function selectExpiry(next: string) {
    choose(next);
    setTime(undefined);
  }
  useEffect(() => {
    if (selection && selection === pair?.expiry) choose(undefined);
  }, [selection, pair?.expiry]);

  const [vix, setVix] = useState<string | null>();
  if (chain && layout) {
    return (
      <section className="premium" aria-label="Straddle workspace">
        <Session
          {...props}
          {...{
            events,
            layout,
            dates: dates!,
            chain,
            vix: vix || undefined,
            selectExpiry,
            setVix,
          }}
          key={active.key + chain.date}
        />
        <MarketContext
          user={props.user}
          onEvents={setEvents}
          segment={active.segment}
        />
      </section>
    );
  }

  const available = chain ? eligible(chain) : [];
  return (
    <section className="premium" aria-label="Straddle workspace">
      <header className="premium-controls">
        <ExpirySelect
          dates={dates ?? []}
          expiry={expiry}
          onChange={selectExpiry}
        />
        <button type="button" onClick={onSearch}>
          Change instrument
        </button>
        {result?.failed && (
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Retry contracts
          </button>
        )}
      </header>
      <div className="premium-empty" role="status">
        {linkError && (
          <p>Shared underlying unavailable. Choose a listed instrument.</p>
        )}
        {!result ? (
          <p>Loading option contracts…</p>
        ) : result.failed ? (
          <p>Unable to load option contracts.</p>
        ) : !dates?.length ? (
          <p>No listed option pairs for {active.symbol}.</p>
        ) : !chain ? (
          <p>
            Saved expiry {expiry} is unavailable. Choose a listed expiry to
            start a new pair.
          </p>
        ) : waitingReference ? (
          <p>Finding the current ATM pair…</p>
        ) : !available.length ? (
          <p>No two-leg strikes are listed for this expiry.</p>
        ) : (
          <>
            <p>Synthetic future unavailable. Choose a fixed strike or retry.</p>
            <button onClick={() => setAttempt((n) => n + 1)}>Retry ATM</button>
            <select
              aria-label="Choose fixed strike"
              value=""
              onChange={(e) => {
                setPair({
                  ...defaultPair(active, chain.date, Number(e.target.value)),
                  ...defaults,
                });
                choose(undefined);
              }}
            >
              <option value="" disabled>
                Choose strike
              </option>
              {available.map((s) => (
                <option value={s.strike} key={s.strike}>
                  {s.strike}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </section>
  );
}

function ExpirySelect({
  dates,
  expiry,
  onChange,
}: {
  dates: Expiry[];
  expiry?: string;
  onChange: (date: string) => void;
}) {
  return (
    <label className="premium-field">
      <span>Expiry</span>
      <select
        aria-label="Expiry"
        value={expiry ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={!dates.length}
      >
        {!dates.some((d) => d.date === expiry) && (
          <option value={expiry ?? ""} disabled>
            {expiry ? shortDate(expiry) + " · unavailable" : "Choose expiry"}
          </option>
        )}
        {dates.map((d) => (
          <option key={d.date} value={d.date}>
            {shortDate(d.date)} · {dte(d.date)} DTE
          </option>
        ))}
      </select>
    </label>
  );
}

function shiftRange(
  range: IRange<Time> | undefined,
  amount: number,
): IRange<Time> | undefined {
  return (
    range && {
      from: (Number(range.from) + amount) as Time,
      to: (Number(range.to) + amount) as Time,
    }
  );
}

function Session({
  events,
  time: cursor,
  setTime: seek,
  layout,
  chain,
  dates,
  vix,
  setPair,
  active,
  save,
  layouts,
  notify,
  dark,
  display,
  onSearch,
  perspective = "standard",
  onWatch,
  onMatched,
  user,
  selectExpiry,
  onLiveSpot,
  savedPairs = [],
  setVix,
}: Props & {
  events: EventItem[];
  layout: Layout;
  chain: Expiry;
  dates: Expiry[];
  vix?: string;
  selectExpiry: (expiry: string) => void;
  setVix: (vix: string | null) => void;
}) {
  const today = dateOf(nowIST());
  const [day, setDay] = useState(cursor == null ? today : dateOf(cursor));
  const [compareDay, setCompareDay] = useState("");
  const [speed, setSpeed] = useState(1);
  const [playing, play] = useState(false);
  const [otherHover, setOtherHover] = useState<number>();
  const [hover, setHover] = useState<number>();
  const [zoom, setZoom] = useState(0);
  const [synced, sync] = useState(true);
  const [range, setRange] = useState<IRange<Time>>();
  const [otherRange, setOtherRange] = useState<IRange<Time>>();
  const [name, setName] = useState("");
  const [status, message] = useState("");
  const [strangle, split] = useState(layout.call !== layout.put);
  const [full, setFull] = useState(false);
  const [details, showDetails] = useState<"replay" | "compare" | "alerts">();
  const panel = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [tab, setTab] = useState("Chart");
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem("premium-view-" + user) || "Chart + Table";
    } catch {
      return "Chart + Table";
    }
  });
  const chartVisible = full || (wide ? view !== "Table only" : tab === "Chart");
  const tableVisible =
    !full && (wide ? view !== "Chart only" : tab === "Chain");
  const insights = wide || tab === "Insights";
  useEffect(() => {
    const container = panel.current!.parentElement!;
    const observer = new ResizeObserver(([e]) =>
      setWide(e.contentRect.width >= 990),
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const selectedOverlays = useMemo(
    () =>
      overlayChoices.filter((k) =>
        (layout.studies ?? layout.overlay).split(",").includes(k),
      ),
    [layout.studies, layout.overlay],
  );
  const [strikeQuery, searchStrike] = useState("");
  const [picking, pickBaseline] = useState(false);
  useEffect(() => {
    setCustom(undefined);
    pickBaseline(false);
    setRange(undefined);
    setOtherRange(undefined);
  }, [layout.call, layout.put, layout.follow, day]);
  const [custom, setCustom] = useState<Sample>();
  const [event, setEvent] = useState<Sample>();
  const previousStrangle = useRef<Pick<Layout, "call" | "put"> | undefined>(
    undefined,
  );
  const sessionDay = cursor == null ? day : dateOf(cursor);
  const change = (patch: Partial<Layout>) =>
    setPair({ ...layout, instrumentKey: active.key, ...patch });
  useEffect(() => {
    if (!selectedOverlays.includes("vix") || vix !== undefined) return;
    const controller = new AbortController();
    market<Instrument[]>("indices", {}, controller.signal)
      .then((indices) => {
        if (!controller.signal.aborted)
          setVix(
            indices.find((i) => i.symbol.replaceAll(" ", "") === "INDIAVIX")
              ?.key ?? null,
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) setVix(null);
      });
    return () => controller.abort();
  }, [selectedOverlays, vix, setVix]);
  useEffect(() => {
    if (layout.call !== layout.put) split(true);
  }, [layout.call, layout.put]);
  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFull(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full]);
  useEffect(() => {
    const exit = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", exit);
    return () => document.removeEventListener("fullscreenchange", exit);
  }, []);

  const series = usePremium(chain, layout, sessionDay, active.segment, vix);
  const [compareId, setCompareId] = useState("");
  const [vertical, stack] = useState(false);
  const other = savedPairs.find(
    (p) => pairId(p.instrument.key, p.layout) === compareId,
  );
  const [external, setExternal] = useState<{ id: string; chain?: Expiry }>();
  useEffect(() => {
    if (!other) return;
    const controller = new AbortController();
    const { instrument, layout: pair } = other;
    market<Expiry[]>(
      "chain",
      {
        key: instrument.key,
        symbol: instrument.symbol,
        segment: derivativesFor(instrument.segment),
      },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted)
          setExternal({
            id: compareId,
            chain: result.find((d) => d.date === pair.expiry),
          });
      })
      .catch(() => {
        if (!controller.signal.aborted) setExternal({ id: compareId });
      });
    return () => controller.abort();
  }, [compareId, other?.instrument.key, other?.layout.expiry]);
  const second = other
    ? external?.id === compareId
      ? external.chain
      : undefined
    : dates.find((d) => d.date === layout.compare);
  const secondSegment = other?.instrument.segment ?? active.segment;
  const compare = usePremium(
    second ?? (compareDay && !other ? chain : undefined),
    other?.layout ?? layout,
    compareDay || sessionDay,
    secondSegment,
    vix,
  );
  const all = series.rows;
  const first = all[0],
    latest = all.at(-1);
  const rows = useMemo(
    () => (cursor === undefined ? all : all.filter((r) => r.time <= cursor)),
    [all, cursor],
  );
  const valid = layout.follow
    ? !!(chain.spot ?? chain.future)
    : chain.strikes.some((s) => s.strike === layout.call && s.CE) &&
      chain.strikes.some((s) => s.strike === layout.put && s.PE);
  const live = valid && cursor == null && sessionDay === today;
  const inSession = live && tradingHours(active.segment);
  const feed = useLivePair(chain, layout, active.segment, live);
  const sample = inSession ? feed?.samples.at(-1) : undefined;
  const confirmed = rows.at(-1);
  const stale =
    !!feed?.issue ||
    !!(
      sample &&
      (nowIST() - sample.time > 15 ||
        (confirmed && sample.time < confirmed.time + 60))
    );
  const fresh = !!sample && !stale;
  const snapshot =
    event &&
    event.time === cursor &&
    event.call === layout.call &&
    event.put === layout.put
      ? event
      : undefined;
  const last =
    snapshot ??
    (sample && (!confirmed || sample.time >= confirmed.time + 60)
      ? sample
      : confirmed);
  const matched =
    confirmed && last && same(last, confirmed) ? confirmed : undefined;
  const ref = chain.spot ?? chain.future;
  const quote = ref && inSession ? feed?.quotes[ref] : undefined;
  const spot = freshQuote(quote, nowIST()) ? quote : undefined;
  useEffect(() => {
    if (ref === active.key) onLiveSpot?.(spot);
  }, [spot, ref, active.key, onLiveSpot]);
  useEffect(() => () => onLiveSpot?.(), [onLiveSpot]);
  const underlying = inSession ? spot?.price : (last?.spot ?? last?.future);
  const { price: synthetic, extra: seedQuotes } = useATMReference(
    chain,
    active.segment,
    inSession,
    underlying,
    last,
    feed?.quotes,
  );
  const currentATM = atm(chain, synthetic)?.strike;
  const activeQuotes = { ...seedQuotes, ...(fresh ? feed?.quotes : {}) };
  const activeKeys =
    feed?.keys ??
    [
      chain.strikes.find((s) => s.strike === layout.call)?.CE,
      chain.strikes.find((s) => s.strike === layout.put)?.PE,
    ].filter((k): k is string => !!k);
  useEffect(() => {
    if (sessionDay === today && latest && !series.failed)
      onMatched({ ...layout, instrumentKey: active.key }, latest.time);
  }, [
    sessionDay,
    today,
    latest?.time,
    series.failed,
    active.key,
    layout.expiry,
    layout.call,
    layout.put,
    layout.follow,
  ]);
  useEffect(() => {
    if (!playing || !first || !latest) return;
    const timer = setTimeout(
      () => seek(Math.min(latest.time, (cursor ?? first.time) + 60)),
      1000 / speed,
    );
    return () => clearTimeout(timer);
  }, [playing, speed, first?.time, latest?.time, cursor, seek]);
  useEffect(() => {
    if (cursor === latest?.time) play(false);
  }, [cursor, latest?.time]);

  function exitFull() {
    setFull(false);
    if (document.fullscreenElement === panel.current)
      void document.exitFullscreen?.().catch(() => {});
  }
  function openFull() {
    setFull(true);
    void panel.current?.requestFullscreen?.().catch(() => {});
  }
  const referenceId = chain.spot ?? chain.future;
  const counts = preferences(display);
  const commodityLots = commodity(active.segment);
  const oiUnit =
    commodityLots || (counts.unit === "Lots" && validLot(chain.lotSize))
      ? "Lots"
      : "Qty";
  const oiLabel = oiUnit === "Lots" ? "lots" : "qty";
  const count = (value: number | undefined) =>
    countIn(value, oiUnit, chain.lotSize, commodityLots);
  const available = eligible(chain);
  const actualCall = layout.follow ? last?.call : layout.call;
  function selectPair(strike: number) {
    if (strangle)
      previousStrangle.current = { call: layout.call, put: layout.put };
    split(false);
    change({ call: strike, put: strike, follow: false });
    setEvent(undefined);
    setCustom(undefined);
  }
  useEffect(() => {
    function step(e: KeyboardEvent) {
      if (
        layout.follow ||
        strangle ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        !["[", "]"].includes(e.key) ||
        document.querySelector('[role="dialog"]') ||
        (e.target as HTMLElement)?.closest?.(
          "input,textarea,select,[contenteditable=true]",
        )
      )
        return;
      const i = available.findIndex((s) => s.strike === layout.call);
      const next = available[i + (e.key === "]" ? 1 : -1)];
      if (i >= 0 && next) {
        e.preventDefault();
        selectPair(next.strike);
      }
    }
    document.addEventListener("keydown", step);
    return () => document.removeEventListener("keydown", step);
  });
  function strikeControl(side: "call" | "put") {
    const candidates = strangle
      ? chain.strikes.filter((s) => (side === "call" ? s.CE : s.PE))
      : available;
    const index = candidates.findIndex((s) => s.strike === layout[side]);
    function setStrike(strike: number) {
      change(strangle ? { [side]: strike } : { call: strike, put: strike });
    }
    const label = strangle
      ? side === "call"
        ? "Call strike"
        : "Put strike"
      : "Pair strike";
    return (
      <div className="premium-strike">
        <label className="premium-field">
          <span>{label}</span>
          <div className="premium-stepper">
            <button
              aria-label={`Lower ${label.toLowerCase()}`}
              disabled={layout.follow || index <= 0}
              onClick={() => setStrike(candidates[index - 1].strike)}
            >
              <ChevronLeft size={16} />
            </button>
            <Settings
              title={"Find " + label.toLowerCase()}
              trigger={
                <button aria-label={"Search " + label.toLowerCase()}>
                  <Search size={15} />
                </button>
              }
            >
              <input
                aria-label="Strike search"
                autoFocus
                inputMode="decimal"
                placeholder="Enter strike"
                value={strikeQuery}
                onChange={(e) => searchStrike(e.target.value)}
              />
              <div className="premium-actions">
                {candidates
                  .filter((s) =>
                    String(s.strike).includes(strikeQuery.replaceAll(",", "")),
                  )
                  .slice(0, 60)
                  .map((s) => (
                    <Dialog.Close
                      key={s.strike}
                      onClick={() => {
                        setStrike(s.strike);
                        searchStrike("");
                      }}
                    >
                      {s.strike}
                    </Dialog.Close>
                  ))}
              </div>
            </Settings>
            <select
              aria-label={label}
              disabled={layout.follow}
              value={layout[side]}
              onChange={(e) => setStrike(+e.target.value)}
            >
              {index < 0 && (
                <option value={layout[side]} disabled>
                  {layout[side]} · unavailable
                </option>
              )}
              {candidates.map((s) => (
                <option key={s.strike} value={s.strike}>
                  {s.strike}
                </option>
              ))}
            </select>
            <button
              aria-label={`Higher ${label.toLowerCase()}`}
              disabled={layout.follow || index >= candidates.length - 1}
              onClick={() => setStrike(candidates[index + 1].strike)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </label>
      </div>
    );
  }

  const average = useMemo(
    () => averagePremium(rows, last, feed?.samples),
    [rows, last, feed?.samples],
  );
  const run =
    last && average == null
      ? []
      : rows.slice(rows.findLastIndex((r) => last && !same(last, r)) + 1);
  const base =
    custom &&
    last &&
    same(custom, last) &&
    run.some((r) => r.time === custom.time)
      ? custom
      : run[0];
  const points = run.map((r) => r.premium);
  if (last && sample === last && feed) {
    const sinceSwitch = feed.samples.findLastIndex((r) => !same(last, r));
    for (const r of feed.samples.slice(sinceSwitch + 1))
      if (!base || r.time >= base.time) points.push(r.premium);
  }
  const high = points.length ? Math.max(...points) : undefined;
  const move =
    last && base ? Number((last.premium - base.premium).toFixed(8)) : undefined;
  const percent =
    move != null && base?.premium ? (100 * move) / base.premium : undefined;
  const current = cursor ?? last?.time;
  const left =
    first && latest
      ? Math.max(first.time, zoom && current != null ? current - zoom * 60 : 0)
      : 0;
  const domain = useMemo(() => [left, current ?? 0], [left, current]);
  const plotRows = useMemo(
    () => rows.filter((r) => r.time >= left),
    [rows, left],
  );
  const delta = compareDay
    ? (Date.parse(compareDay) - Date.parse(sessionDay)) / 1000
    : 0;
  const metric = layout.panel ?? "premium";
  const extra = metric !== "premium" && !second && !other && !compareDay;
  const secondRows = useMemo(() => {
    const samples = extra
      ? rows
      : compare.rows.filter(
          (r) => current === undefined || r.time <= current + delta,
        );
    return samples.flatMap((r) => {
      if (synced && r.time < left + delta) return [];
      if (metric === "premium") return [r];
      const v =
        metric === "oi"
          ? countIn(
              r.oi,
              oiUnit,
              second ? second.lotSize : chain.lotSize,
              commodity(secondSegment),
            )
          : r[metric];
      return v == null ? [] : [{ ...r, premium: v }];
    });
  }, [
    metric,
    extra,
    rows,
    compare.rows,
    current,
    delta,
    synced,
    left,
    oiUnit,
    chain.lotSize,
    second,
    secondSegment,
  ]);
  const secondLayout = useMemo(
    () => ({
      ...(other?.layout ?? layout),
      expiry: second?.date ?? chain.date,
      interval: layout.secondInterval ?? layout.interval,
      overlay:
        metric === "premium" ? (other?.layout ?? layout).overlay : "none",
      candles: metric === "premium" && layout.candles,
    }),
    [layout, other, second?.date, chain.date, metric],
  );
  const secondDomain = useMemo(
    () =>
      synced && first
        ? domain.map((t) => t + delta)
        : [secondRows[0]?.time ?? 0, secondRows.at(-1)?.time ?? 0],
    [synced, domain, delta, first, secondRows],
  );
  const freshness =
    cursor != null
      ? "Replay"
      : sessionDay !== today
        ? "Historical"
        : !valid
          ? "Unavailable"
          : !inSession
            ? "Market closed"
            : stale
              ? "Delayed · " + (feed?.issue ?? "stale")
              : fresh
                ? "● Live · 3s"
                : "Loading live quotes";
  function pin() {
    if (last) {
      change({ follow: false, call: last.call, put: last.put });
      split(false);
    }
  }
  function switchStrategy(next: boolean) {
    if (!next && strangle)
      previousStrangle.current = { call: layout.call, put: layout.put };
    split(next);
    if (next && previousStrangle.current)
      return change({ ...previousStrangle.current, follow: false });
    if (next && layout.follow && last)
      change({ follow: false, call: last.call, put: last.put });
    else if (next) change({ follow: false });
    else if (strangle) change({ put: layout.call });
  }
  function copyLink() {
    const q = new URLSearchParams(
      Object.entries({ ...layout, instrumentKey: active.key })
        .filter(([, v]) => v != null)
        .map(([k, v]) => [k, String(v)]),
    );
    navigator.clipboard
      .writeText(location.origin + "/straddle?" + q)
      .then(() => message("Link copied"))
      .catch(() => message("Clipboard unavailable"));
  }
  function show(which: typeof details) {
    showDetails(details === which ? undefined : which);
  }
  return (
    <>
      <header className="premium-controls pair-controls">
        <ExpirySelect
          dates={dates}
          expiry={chain.date}
          onChange={selectExpiry}
        />
        <label className="premium-field">
          <span>Strategy</span>
          <select
            aria-label="Strategy"
            value={strangle ? "strangle" : "straddle"}
            onChange={(e) => switchStrategy(e.target.value === "strangle")}
          >
            <option value="straddle">Straddle</option>
            <option value="strangle">Strangle</option>
          </select>
        </label>
        {layout.follow ? (
          <div className="premium-field">
            <span>Pair strike</span>
            <button
              disabled={actualCall == null}
              onClick={pin}
              title="Lock the strike shown at the selected minute"
            >
              <Crosshair size={15} /> Pin{" "}
              {actualCall == null ? "strike" : strikeFormat.format(actualCall)}
            </button>
          </div>
        ) : (
          strikeControl("call")
        )}
        {strangle && strikeControl("put")}
        {strangle ? (
          <select
            aria-label="Symmetric strangle offsets"
            value=""
            onChange={(e) => {
              const i = available.findIndex((s) => s.strike === currentATM),
                n = +e.target.value;
              if (n && available[i + n] && available[i - n])
                change({
                  call: available[i + n].strike,
                  put: available[i - n].strike,
                  follow: false,
                });
            }}
          >
            <option value="">Offsets</option>
            {[1, 2, 3, 5].map((n) => (
              <option
                key={n}
                value={n}
                disabled={
                  currentATM == null ||
                  !available[
                    available.findIndex((s) => s.strike === currentATM) - n
                  ] ||
                  !available[
                    available.findIndex((s) => s.strike === currentATM) + n
                  ]
                }
              >
                ATM ±{n}
              </option>
            ))}
          </select>
        ) : (
          <button
            onClick={() => currentATM != null && selectPair(currentATM)}
            disabled={currentATM == null}
            title="Lock the strike nearest the synthetic future"
          >
            ATM
          </button>
        )}
        <label className="premium-field">
          <span>Tracking</span>
          <select
            disabled={strangle}
            aria-label="Strike tracking"
            value={layout.follow ? "follow" : "fixed"}
            onChange={(e) => {
              if (e.target.value === "follow") change({ follow: true });
              else if (last) pin();
              else change({ follow: false });
            }}
          >
            <option value="fixed">Fixed</option>
            <option value="follow" disabled={!referenceId}>
              Follow ATM
            </option>
          </select>
        </label>
        <Settings
          title="Straddle settings"
          trigger={
            <button
              type="button"
              className="premium-icon"
              aria-label="Straddle settings"
            >
              <SlidersHorizontal size={17} />
            </button>
          }
        >
          <div className="premium-settings-fields">
            <label>
              Chart style
              <select
                value={layout.candles ? "candles" : "line"}
                onChange={(e) =>
                  change({ candles: e.target.value === "candles" })
                }
              >
                <option value="line">Line</option>
                <option value="candles">Sampled candles</option>
              </select>
            </label>
            <label>
              Visible range
              <select
                value={zoom}
                onChange={(e) => {
                  setZoom(+e.target.value);
                  setRange(undefined);
                }}
              >
                {[0, 30, 60, 120].map((n) => (
                  <option value={n} key={n}>
                    {n ? n + " min" : "Session"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p>
            Provisional candles use paired samples every 3s. Completed minutes
            use paired closes. Sampled highs and lows may miss short spikes.
            Gaps show missing or unmatched legs.
          </p>
          {selectedOverlays.some((k) => k.toLowerCase().includes("vwap")) && (
            <p>VWAP uses reported minute volume to weight leg closes.</p>
          )}
          <p>
            ATM is the listed strike closest to the synthetic future. We use
            strike + CE − PE at the paired strike nearest the underlying,
            without financing adjustments.
          </p>
          {selectedOverlays.includes("future") && (
            <p>Future expiry {chain.futureExpiry ?? "unavailable"}</p>
          )}
          <div className="premium-actions">
            <input
              aria-label="Layout name"
              placeholder="Layout name"
              maxLength={45}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button
              disabled={!name.trim()}
              onClick={() => {
                save({
                  ...layouts,
                  [name.trim()]: { ...layout, instrumentKey: active.key },
                });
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
                  seek(undefined);
                  setPair(next);
                }
              }}
            >
              <option value="">Saved layouts</option>
              {Object.entries(layouts)
                .filter(([, item]) =>
                  item.instrumentKey
                    ? item.instrumentKey === active.key
                    : item.symbol === active.symbol,
                )
                .map(([key]) => (
                  <option key={key}>{key}</option>
                ))}
            </select>
            <button onClick={copyLink}>Copy link</button>
            <button onClick={onSearch}>Change instrument</button>
            <span role="status">{status}</span>
          </div>
        </Settings>
        {wide && (
          <select
            aria-label="Workspace layout"
            value={view}
            onChange={(e) => {
              setView(e.target.value);
              try {
                localStorage.setItem("premium-view-" + user, e.target.value);
              } catch {}
            }}
          >
            {["Chart + Table", "Chart only", "Table only"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        )}
      </header>
      <div
        className={full ? "premium-card premium-fullscreen" : "premium-card"}
        ref={panel}
      >
        <div className="premium-chart-head">
          <div>
            <div className="premium-kicker">
              <span>
                {layout.follow ? (
                  <Crosshair size={13} />
                ) : (
                  <LockKeyhole size={13} />
                )}
                {layout.follow ? "Follow ATM" : "Fixed pair"}
              </span>
              <span className="pair-expiry">
                {shortDate(chain.date)} expiry
              </span>
              {snapshot && (
                <span>Recorded sample · chart shows minute closes</span>
              )}
              <span data-tone={fresh ? "positive" : undefined}>
                {freshness}
                {last
                  ? " · " +
                    stamp(last.time) +
                    " IST" +
                    (last === confirmed ? " close" : "")
                  : ""}
              </span>
            </div>
            <div
              className="premium-value"
              style={{ opacity: stale && inSession ? 0.65 : 1 }}
            >
              <strong>
                {fmt(last?.premium)} <small>pts</small>
              </strong>
              {move != null && (
                <span data-tone={moveTone(move, perspective)}>
                  {signed(move)} ({signed(percent)}%) since {clock(base.time)}
                </span>
              )}
            </div>
            {last && (
              <div className="premium-legs">
                <span>
                  {strikeFormat.format(last.call)} CE{" "}
                  <b>{fmt(last.ce.price)}</b>
                </span>
                <span>
                  {strikeFormat.format(last.put)} PE <b>{fmt(last.pe.price)}</b>
                </span>
              </div>
            )}
          </div>
          <div className="pair-summary">
            <div className="pair-reference">
              <span>
                {chain.spot ? "Spot" : "Future"}
                <b>{fmt(underlying)}</b>
              </span>
              <span>
                Synthetic future<b>{fmt(synthetic)}</b>
              </span>
              <span>
                ATM strike
                <b>
                  {currentATM == null ? "—" : strikeFormat.format(currentATM)}
                </b>
              </span>
            </div>
            <details open={wide}>
              <summary>Details · {dte(chain.date)} DTE</summary>
              <div>
                {[
                  ["Average", fmt(average)],
                  ["CE + PE VWAP", fmt(matched?.vwap)],
                  [
                    "Pair OI · " + oiLabel,
                    count(matched?.oi) == null
                      ? "—"
                      : formatCount(count(matched?.oi), counts.format),
                  ],
                ].map(([k, v]) => (
                  <span key={k}>
                    {k}
                    <b>{v}</b>
                  </span>
                ))}
              </div>
            </details>
          </div>
          <div className="premium-chart-actions">
            <button
              className="premium-icon"
              aria-label="Save pair to watchlist"
              title="Save pair to watchlist"
              disabled={!valid}
              onClick={() =>
                onWatch({ ...layout, instrumentKey: active.key }, latest?.time)
              }
            >
              <Bookmark size={17} />
            </button>
            <button
              className="premium-icon"
              aria-label={full ? "Exit fullscreen" : "Fullscreen chart"}
              onClick={full ? exitFull : openFull}
            >
              {full ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          </div>
        </div>
        {!wide && !full && (
          <nav className="pair-tabs" aria-label="Straddle views">
            {["Chart", "Chain", "Insights"].map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
          </nav>
        )}
        <div
          className="pair-workspace"
          data-split={chartVisible && tableVisible}
        >
          <div hidden={!chartVisible} className="pair-chart">
            <div className="premium-chart-toolbar" aria-label="Chart timeframe">
              {dayIntervals.map((interval) => (
                <button
                  key={interval}
                  aria-pressed={layout.interval === interval}
                  onClick={() => {
                    setRange(undefined);
                    change({ interval });
                  }}
                >
                  {interval}m
                </button>
              ))}
              <button
                disabled={!run.length}
                aria-pressed={picking}
                onClick={() =>
                  custom ? setCustom(undefined) : pickBaseline(!picking)
                }
              >
                {custom
                  ? "Reset baseline"
                  : picking
                    ? "Tap a close"
                    : "Set baseline"}
              </button>
              <span>
                {sessionDay === today ? "Today" : shortDate(sessionDay)} · IST
              </span>
              {series.failed && all.length > 0 && (
                <button onClick={series.retry}>Refresh failed · Retry</button>
              )}
              <button
                aria-pressed={layout.candles}
                onClick={() => change({ candles: !layout.candles })}
              >
                {layout.candles ? "Candles" : "Line"}
              </button>
              <Settings
                title="Overlays"
                trigger={
                  <button>Overlays {selectedOverlays.length || ""}</button>
                }
              >
                <div className="premium-overlay-list">
                  {overlayChoices.map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={selectedOverlays.includes(k)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...selectedOverlays, k]
                            : selectedOverlays.filter((v) => v !== k);
                          change({
                            overlay: next[0] ?? "none",
                            studies: next.join(","),
                          });
                        }}
                      />
                      {overlays[k].replace("qty", oiLabel)}
                    </label>
                  ))}
                </div>
                <button
                  onClick={() =>
                    change({ overlay: "none", studies: undefined })
                  }
                >
                  Premium only
                </button>
              </Settings>
            </div>
            {!valid ? (
              <div className="premium-empty" role="status">
                Contract unavailable. Select a listed strike or expiry.
              </div>
            ) : series.failed && !all.length && !sample ? (
              <div className="premium-empty" role="status">
                <p>Unable to load premium history.</p>
                <button onClick={series.retry}>Retry history</button>
              </div>
            ) : series.loading && !sample ? (
              <div className="premium-empty" role="status">
                Matching paired minute closes…
              </div>
            ) : (
              <div
                className="premium-grid"
                style={
                  vertical
                    ? { gridTemplateColumns: "minmax(0,1fr)" }
                    : undefined
                }
              >
                <PremiumPlot
                  {...{
                    layout,
                    hover,
                    setHover,
                    domain,
                    events,
                    dark,
                    perspective,
                  }}
                  rows={plotRows}
                  onBaseline={
                    picking
                      ? (r) => {
                          if (run.includes(r)) {
                            setCustom(r);
                            pickBaseline(false);
                          }
                        }
                      : undefined
                  }
                  baselineTime={custom?.time}
                  liveSamples={inSession ? feed?.samples : undefined}
                  averageRows={rows}
                  selectedOverlays={selectedOverlays}
                  sessionOpen={commodityLots ? 32400 : 33300}
                  countFormat={counts.format}
                  oiUnit={oiLabel}
                  oiDivisor={
                    oiUnit === "Lots" && !commodityLots
                      ? chain.lotSize
                      : undefined
                  }
                  range={synced ? otherRange : undefined}
                  onRange={(next) => setRange(next ?? undefined)}
                />
                {(second || (!other && compareDay) || extra) && (
                  <div className="premium-second">
                    <p>
                      {other?.instrument.symbol}{" "}
                      {metric === "premium"
                        ? "Premium"
                        : metric === "spot"
                          ? "Spot"
                          : "Combined OI"}{" "}
                      · {shortDate(second?.date ?? chain.date)} expiry ·{" "}
                      {shortDate(compareDay || sessionDay)} session
                    </p>
                    <PremiumPlot
                      sessionOpen={commodity(secondSegment) ? 32400 : 33300}
                      metric={metric}
                      events={events}
                      layout={secondLayout}
                      dark={dark}
                      perspective={perspective}
                      hover={
                        synced
                          ? hover == null
                            ? undefined
                            : hover + delta
                          : otherHover
                      }
                      setHover={(t) =>
                        synced
                          ? setHover(t == null ? undefined : t - delta)
                          : setOtherHover(t)
                      }
                      rows={secondRows}
                      countFormat={counts.format}
                      oiUnit={oiLabel}
                      oiDivisor={
                        oiUnit === "Lots" && !commodity(secondSegment)
                          ? (second?.lotSize ?? chain.lotSize)
                          : undefined
                      }
                      domain={secondDomain}
                      range={synced ? shiftRange(range, delta) : undefined}
                      onRange={(next) =>
                        setOtherRange(
                          synced && next ? shiftRange(next, -delta) : undefined,
                        )
                      }
                    />
                  </div>
                )}
              </div>
            )}
          </div>
          <div hidden={!tableVisible} className="pair-table">
            <StrikeTable
              chain={chain}
              segment={active.segment}
              visible={tableVisible}
              live={inSession}
              atm={currentATM}
              synthetic={synthetic}
              selected={strangle ? undefined : actualCall}
              fixed={!layout.follow}
              activeQuotes={activeQuotes}
              activeKeys={
                inSession
                  ? [...activeKeys, ...Object.keys(activeQuotes)]
                  : undefined
              }
              display={display}
              perspective={perspective}
              strangle={strangle}
              replay={!inSession ? last : undefined}
              snapshotLabel={freshness}
              onSelect={selectPair}
            />
          </div>
        </div>
      </div>
      <nav className="premium-actions analysis-tabs" aria-label="Pair analysis">
        <button
          aria-expanded={details === "replay"}
          onClick={() => show("replay")}
        >
          Replay
        </button>
        <button
          aria-expanded={details === "compare"}
          onClick={() => show("compare")}
        >
          Compare charts
        </button>
        <button
          aria-expanded={details === "alerts"}
          onClick={() => show("alerts")}
        >
          <Activity size={15} /> Pair alerts
        </button>
      </nav>
      <LiveAlerts
        key={[
          active.key,
          chain.date,
          layout.call,
          layout.put,
          layout.follow,
        ].join("/")}
        user={user}
        layout={layout}
        sample={fresh ? sample : undefined}
        notify={notify}
        expanded={details === "alerts"}
        open={(r) => {
          play(false);
          setEvent(r);
          panel.current?.parentElement?.scrollTo({ top: 0 });
          seek(r.time);
          change({ call: r.call, put: r.put, follow: false });
          setTab("Chart");
          showDetails("replay");
        }}
      />
      <div className="premium-tools" hidden={details !== "replay"}>
        <h3>Session replay</h3>
        <div className="premium-actions">
          <label className="premium-field">
            <span>Session date</span>
            <input
              type="date"
              max={today}
              value={sessionDay}
              onChange={(e) => {
                if (!e.target.value) return;
                play(false);
                seek(undefined);
                setDay(e.target.value);
                setRange(undefined);
              }}
            />
          </label>
          {(!first || !latest) && (cursor != null || sessionDay !== today) && (
            <button
              onClick={() => {
                play(false);
                setEvent(undefined);
                seek(undefined);
                setDay(today);
              }}
            >
              Latest
            </button>
          )}
          {first && latest && (
            <>
              <button
                onClick={() => {
                  if (!playing && (cursor == null || cursor >= latest.time))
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
              <time>{clock(current!)} IST</time>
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
                  setEvent(undefined);
                  panel.current?.parentElement?.scrollTo({ top: 0 });
                  setDay(today);
                }}
              >
                Latest
              </button>
            </>
          )}
        </div>
      </div>
      <div className="premium-tools" hidden={details !== "compare"}>
        <h3>Compare charts</h3>
        <div className="premium-actions">
          <label className="premium-field">
            <span>Compare pair</span>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
            >
              <option value="">Current instrument</option>
              {savedPairs.map(({ instrument, layout: l }) => {
                const id = pairId(instrument.key, l);
                return (
                  <option key={id} value={id}>
                    {instrument.symbol} · {shortDate(l.expiry)} ·{" "}
                    {l.follow ? "ATM" : l.call + " / " + l.put}
                  </option>
                );
              })}
            </select>
            {!savedPairs.length && (
              <small>Save a pair to compare instruments</small>
            )}
            {other && !second && (
              <small>
                {external?.id === compareId
                  ? "Saved expiry unavailable"
                  : "Checking saved expiry…"}
              </small>
            )}
          </label>
          <label>
            <input
              type="checkbox"
              checked={vertical}
              onChange={() => stack(!vertical)}
            />{" "}
            Stack charts
          </label>
          <label className="premium-field">
            <span>Second panel</span>
            <select
              value={metric}
              onChange={(e) =>
                change({ panel: e.target.value as Layout["panel"] })
              }
            >
              <option value="premium">Premium</option>
              <option value="spot">Spot</option>
              <option value="oi">Combined OI</option>
            </select>
          </label>
          <label className="premium-field">
            <span>Timeframe</span>
            <select
              value={layout.secondInterval ?? 0}
              onChange={(e) =>
                change({ secondInterval: +e.target.value || undefined })
              }
            >
              <option value="0">Sync interval</option>
              {dayIntervals.map((n) => (
                <option key={n} value={n}>
                  {n}m
                </option>
              ))}
            </select>
          </label>
          <label className="premium-field">
            <span>Expiry</span>
            <select
              disabled={!!other}
              value={layout.compare}
              onChange={(e) => change({ compare: e.target.value })}
            >
              <option value="">Same expiry</option>
              {dates
                .filter((d) => d.date !== chain.date)
                .map((d) => (
                  <option key={d.date} value={d.date}>
                    {shortDate(d.date)}
                  </option>
                ))}
            </select>
          </label>
          <label className="premium-field">
            <span>Session date</span>
            <input
              type="date"
              max={today}
              value={compareDay}
              onChange={(e) => setCompareDay(e.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={synced}
              onChange={() => {
                sync(!synced);
                setRange(undefined);
                setOtherRange(undefined);
              }}
            />{" "}
            Sync cursor and zoom
          </label>
        </div>
      </div>
      <div className="premium-tools" hidden={details !== "alerts"}>
        <Scanner
          key={JSON.stringify([
            sessionDay,
            layout.call,
            layout.put,
            layout.follow,
          ])}
          rows={rows}
          perspective={perspective}
          oiUnit={oiLabel}
          oiDivisor={
            oiUnit === "Lots" && !commodityLots ? chain.lotSize : undefined
          }
          layout={layout}
          notify={notify}
          live={fresh}
          open={(r) => {
            play(false);
            seek(r.time);
            change({ call: r.call, put: r.put, follow: false });
            showDetails("replay");
          }}
        />
      </div>
      <div hidden={!insights}>
        <div className="premium-card premium-insights">
          <div>
            <h3>Premium decay</h3>
            <p>
              {base
                ? `From ${clock(base.time)} IST · ${base === custom ? "custom" : "first matched"} ${layout.follow ? "close since ATM switch" : "close of this pair"}`
                : "Waiting for a matched baseline"}
            </p>
            <dl className="premium-metrics">
              <dt>Baseline</dt>
              <dd>{fmt(base?.premium)}</dd>
              <dt>Sampled high</dt>
              <dd>{fmt(points.length ? Math.max(...points) : undefined)}</dd>
              <dt>Sampled low</dt>
              <dd>{fmt(points.length ? Math.min(...points) : undefined)}</dd>
              <dt>Decay</dt>
              <dd>{move == null ? "—" : signed(-move) + " pts"}</dd>
              <dt>Decay since first close</dt>
              <dd>
                {last && run[0] ? signed(run[0].premium - last.premium) : "—"}
              </dd>
              <dt>Decay from high</dt>
              <dd>
                {last && high != null ? signed(high - last.premium) : "—"}
              </dd>
              <dt>Decay / hour</dt>
              <dd>
                {last && base && last.time > base.time
                  ? signed(
                      ((base.premium - last.premium) * 3600) /
                        (last.time - base.time),
                    )
                  : "—"}
              </dd>
              <dt>Premium vs VWAP</dt>
              <dd>
                {last && matched?.vwap != null
                  ? signed(last.premium - matched.vwap)
                  : "—"}
              </dd>
              <dt>CE change</dt>
              <dd>
                {last && base ? signed(last.ce.price - base.ce.price) : "—"}
              </dd>
              <dt>PE change</dt>
              <dd>
                {last && base ? signed(last.pe.price - base.pe.price) : "—"}
              </dd>
              <dt>Combined OI</dt>
              <dd>
                {count(matched?.oi) == null
                  ? "—"
                  : formatCount(count(matched?.oi), counts.format) +
                    " " +
                    oiLabel}
              </dd>
              {!commodityLots && validLot(chain.lotSize) && (
                <>
                  <dt>Premium per lot</dt>
                  <dd>
                    {last ? "₹" + money(chain.lotSize * last.premium) : "—"}
                  </dd>
                </>
              )}
            </dl>
          </div>
          <div>
            <h3>Premium movement</h3>
            <p>Same pair and contiguous closes in each window.</p>
            <table className="premium-movement">
              <thead>
                <tr>
                  <th>Window</th>
                  <th>Points</th>
                  <th>Change</th>
                  <th>CE</th>
                  <th>PE</th>
                </tr>
              </thead>
              <tbody>
                {[1, 3, 5, 15, 30].map((minutes) => {
                  const m = movement(run, minutes);
                  return (
                    <tr key={minutes}>
                      <th scope="row">{minutes}m</th>
                      <td data-tone={m && moveTone(m.delta, perspective)}>
                        {signed(m?.delta)}
                      </td>
                      <td>{m ? signed(m.percent) + "%" : "—"}</td>
                      <td>{signed(m?.ce)}</td>
                      <td>{signed(m?.pe)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div hidden={!insights}>
        <DecayHistory
          {...{ active, dates, chain, layout, day: sessionDay, rows: all }}
          userKey={user}
        />
      </div>
    </>
  );
}
function Scanner({
  rows,
  perspective,
  oiUnit,
  oiDivisor,
  layout,
  live,
  notify,
  open,
}: {
  rows: Sample[];
  perspective: Perspective;
  oiUnit: string;
  oiDivisor?: number;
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
        ? countIn(
            m.end.oi - m.start.oi,
            "Lots",
            oiDivisor,
            oiDivisor === undefined,
          )
        : undefined;
    const value =
      metric === "Move %"
        ? m.percent
        : metric === "Move points"
          ? m.delta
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
    <article className="pair-scanner">
      <h3>
        Pair scanner{" "}
        <small>
          {layout.symbol} · {shortDate(layout.expiry)} · Completed minutes
        </small>
      </h3>
      <header>
        <select
          value={metric}
          aria-label="Signal"
          onChange={(e) => measure(e.target.value)}
        >
          {[
            "Move %",
            "Move points",
            "OI change",
            "Premium",
            "CE spike",
            "PE spike",
          ].map((m) => (
            <option key={m}>{m}</option>
          ))}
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
        <label className="scan-input">
          <input
            aria-label="Threshold"
            type="number"
            min="0"
            step="any"
            value={threshold}
            onChange={(e) => setThreshold(Math.max(0, +e.target.value))}
          />
          {metric === "Move %" ? "%" : metric === "OI change" ? oiUnit : "pts"}
        </label>
        <label className="scan-input">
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
        </label>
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
        <small>Foreground only</small>
      </header>
      <small role="status">
        {hits.length
          ? hits.length + " matching minutes · newest first"
          : "No minutes match these filters."}
      </small>
      {hits.length > 0 && (
        <div className="hits">
          <div className="hit-row hit-head">
            <span>Time (IST)</span>
            <span>CE / PE strike</span>
            <span>Premium (pts)</span>
            <span>Move</span>
            <span>CE Δ</span>
            <span>PE Δ</span>
            <span>OI Δ ({oiUnit})</span>
          </div>
          {hits.map(({ start, end, percent, delta, ce, pe, oi }) => (
            <button
              className="hit-row"
              key={end.time}
              onClick={() => open(end)}
            >
              <time>{clock(end.time)}</time>
              <span>
                {end.call.toLocaleString("en-IN")} /{" "}
                {end.put.toLocaleString("en-IN")}
              </span>
              <span>
                {fmt(start.premium)} → {fmt(end.premium)}
              </span>
              <b data-tone={moveTone(delta, perspective)}>
                {signed(delta)} ({signed(percent)}%)
              </b>
              <span>{signed(ce)}</span>
              <span>{signed(pe)}</span>
              <span data-unit={oiUnit}>{signed(oi)}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
