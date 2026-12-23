"use client";

import { ChevronDown, History as HistoryIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { market } from "../lib/account";
import {
  alignDecay,
  comparableSessions,
  daysToExpiry,
  decaySession,
  earlierExpiries,
  previousSession,
  rememberSession,
  sessionAtDTE,
  sessionDate,
  sessionKey,
  type DecaySession,
} from "../lib/decay-history";
import { money, nowIST, type Bar, type Instrument } from "../lib/market";
import type { Expiry, History } from "../lib/option-chain";
import { join, type Layout, type Sample } from "../lib/premium";

type Props = {
  active: Instrument;
  dates: Expiry[];
  chain: Expiry;
  layout: Layout;
  rows: Sample[];
  day: string;
  userKey?: string | null;
};

const modes = [
  ["session", "Previous session"],
  ["expiry", "Previous expiry"],
  ["multiple", "Historical days"],
  ["average", "Average decay"],
] as const;
type Mode = (typeof modes)[number][0];
const colours = ["#776cf0", "#1d9681", "#ba7432", "#c55490", "#397fc5"];
const dateLabel = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
const timeLabel = (minute: number) =>
  new Date(minute * 60000).toISOString().slice(11, 16);

function readArchive(key: string): DecaySession[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export default function DecayHistory(props: Props) {
  const { active, layout, day, rows, userKey } = props;
  const store = "stockview-decay-v1-" + (userKey ?? "local");
  const reference = useMemo(
    () =>
      decaySession(
        {
          instrument: active.key,
          date: day,
          expiry: layout.expiry,
          call: layout.call,
          put: layout.put,
        },
        rows,
      ),
    [active.key, day, layout.expiry, layout.call, layout.put, rows],
  );
  const [open, setOpen] = useState(false);
  const [archive, setArchive] = useState<DecaySession[]>([]);
  const memory = useRef<DecaySession[]>([]);
  const [storageNotice, setStorageNotice] = useState("");

  useEffect(() => {
    memory.current = readArchive(store);
    setArchive(memory.current);
    setStorageNotice("");
  }, [store]);

  const remember = useCallback(
    (session: DecaySession) => {
      const current = readArchive(store);
      const recovered = current.length ? current : memory.current;
      const next = rememberSession(recovered, session);
      memory.current = next;
      setArchive(next);
      try {
        localStorage.setItem(store, JSON.stringify(next));
      } catch {
        setStorageNotice(
          "Browser storage is unavailable. This observation may be lost on reload.",
        );
      }
    },
    [store],
  );

  useEffect(() => {
    if (!layout.follow && reference.minutes.length) remember(reference);
  }, [reference, layout.follow, remember]);

  return (
    <details
      className="decay-history"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <HistoryIcon size={16} aria-hidden="true" />
        Historical decay
        <ChevronDown size={16} className="decay-chevron" aria-hidden="true" />
      </summary>
      {open &&
        (layout.follow ? (
          <p>Pin a fixed pair to compare decay across sessions.</p>
        ) : (
          <HistoryComparison
            key={JSON.stringify([store, sessionKey(reference)])}
            {...props}
            {...{ reference, archive, remember, storageNotice }}
          />
        ))}
    </details>
  );
}

function HistoryComparison({
  active,
  chain,
  dates,
  layout,
  reference,
  archive,
  remember,
  storageNotice,
}: Props & {
  reference: DecaySession;
  archive: DecaySession[];
  remember: (session: DecaySession) => void;
  storageNotice: string;
}) {
  const [mode, setMode] = useState<Mode>("session");
  const [sessionState, setSessionState] = useState<{
    barDates: Bar[];
    failed?: boolean;
  }>();
  const [attempt, retry] = useState(0);
  const [selection, select] = useState<string[]>();
  const [requestedDate, setRequestedDate] = useState("");
  const [requestedExpiry, setRequestedExpiry] = useState(chain.date);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const key = chain.spot || chain.future || active.key;

  useEffect(() => {
    const controller = new AbortController();
    market<Bar[]>("candles", { ids: key, interval: "1D" }, controller.signal)
      .then((barDates) => {
        if (!controller.signal.aborted) setSessionState({ barDates });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSessionState({ barDates: [], failed: true });
      });
    return () => controller.abort();
  }, [key, attempt]);

  const previousDate =
    sessionState && previousSession(sessionState.barDates, reference.date);
  const dte = daysToExpiry(reference.date, reference.expiry);
  const saved = comparableSessions(reference, archive).sort(
    (a, b) => b.date.localeCompare(a.date) || b.expiry.localeCompare(a.expiry),
  );
  const lastExpiry = earlierExpiries(
    reference,
    archive,
    dates.map((expiry) => expiry.date),
  )[0];
  const equivalentDate =
    lastExpiry && dte >= 0 ? sessionAtDTE(lastExpiry, dte) : undefined;
  const previous = saved.find(
    (item) => item.expiry === chain.date && item.date === previousDate,
  );
  const expiryDay = saved.find(
    (item) => item.expiry === lastExpiry && item.date === equivalentDate,
  );
  const equivalent = saved.filter(
    (item) =>
      item.expiry < reference.expiry &&
      daysToExpiry(item.date, item.expiry) === dte,
  );
  const picked = selection ?? saved.slice(0, 3).map(sessionKey);
  const comparisons =
    mode === "session"
      ? previous
        ? [previous]
        : []
      : mode === "expiry"
        ? expiryDay
          ? [expiryDay]
          : []
        : mode === "average"
          ? equivalent.slice(0, 5)
          : saved.filter((item) => picked.includes(sessionKey(item)));
  const chart = alignDecay([reference, ...comparisons]);
  const listed = useMemo(
    () =>
      dates.filter(
        (expiry) =>
          expiry.date <= chain.date &&
          expiry.strikes.some(
            (strike) => strike.strike === layout.call && strike.CE,
          ) &&
          expiry.strikes.some(
            (strike) => strike.strike === layout.put && strike.PE,
          ),
      ),
    [chain.date, dates, layout.call, layout.put],
  );
  const earliestDate = sessionDate(nowIST() - 365 * 86400);
  const latestDate = sessionDate(Date.parse(reference.date) / 1000 - 86400);
  const canLoad = (expiry: string, date: string) =>
    date >= earliestDate &&
    date < reference.date &&
    date <= expiry &&
    listed.some((item) => item.date === expiry);

  async function load(expiryDate: string, date: string) {
    const expiry = listed.find((item) => item.date === expiryDate);
    if (loading || !expiry || !canLoad(expiryDate, date)) return;
    const call = expiry.strikes.find(
      (strike) => strike.strike === layout.call,
    )?.CE;
    const put = expiry.strikes.find(
      (strike) => strike.strike === layout.put,
    )?.PE;
    if (!call || !put) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setNotice("");
    try {
      const data = await market<History>(
        "oi-history",
        { ids: [call, put].join(","), date },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const rows = join(
        expiry,
        { ...layout, expiry: expiryDate, follow: false },
        data,
      );
      const session = decaySession(
        { ...reference, expiry: expiryDate, date },
        rows,
      );
      if (!session.minutes.length) {
        setNotice("No matched minutes were returned for this pair and date.");
        return;
      }
      remember(session);
      setNotice(
        `Loaded ${session.minutes.length} matched minutes for ${dateLabel(date)}.`,
      );
    } catch {
      if (!controller.signal.aborted)
        setNotice("History could not be loaded. Try again.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <div className="decay-body">
      <p>
        Fixed {money(layout.call)} CE / {money(layout.put)} PE ·{" "}
        {dateLabel(chain.date)} expiry · {dateLabel(reference.date)} session
      </p>
      <div className="decay-tabs" aria-label="Decay comparison">
        {modes.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id);
              setNotice("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "session" &&
        !previous &&
        (previousDate && canLoad(chain.date, previousDate) ? (
          <button
            type="button"
            onClick={() => load(chain.date, previousDate)}
            disabled={loading}
          >
            Load {dateLabel(previousDate)}
          </button>
        ) : sessionState?.failed ? (
          <p>
            Previous trading date unavailable.{" "}
            <button
              type="button"
              onClick={() => {
                setSessionState(undefined);
                retry(attempt + 1);
              }}
            >
              Retry
            </button>
          </p>
        ) : (
          <p>
            {sessionState
              ? "No earlier trading session was found in the reference feed."
              : "Checking the reference instrument’s trading dates…"}
          </p>
        ))}
      {mode === "expiry" &&
        !expiryDay &&
        (lastExpiry && equivalentDate && canLoad(lastExpiry, equivalentDate) ? (
          <button
            type="button"
            onClick={() => load(lastExpiry, equivalentDate)}
            disabled={loading}
          >
            Load {dateLabel(equivalentDate)} · {dateLabel(lastExpiry)} expiry
          </button>
        ) : (
          <p>
            {lastExpiry && equivalentDate
              ? `No saved data for ${dateLabel(lastExpiry)} expiry at ${dte} DTE. The broker directory must list the pair to fetch it.`
              : "No earlier expiry is available for this instrument. Past expiries appear after their data has been collected."}
          </p>
        ))}
      {mode === "multiple" && (
        <div>
          <div className="decay-form">
            <label>
              Listed expiry
              <select
                value={requestedExpiry}
                onChange={(event) => setRequestedExpiry(event.target.value)}
              >
                {listed.map((expiry) => (
                  <option key={expiry.date} value={expiry.date}>
                    {dateLabel(expiry.date)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Session date
              <input
                type="date"
                min={earliestDate}
                max={
                  requestedExpiry < latestDate ? requestedExpiry : latestDate
                }
                value={requestedDate}
                onChange={(event) => setRequestedDate(event.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={loading || !canLoad(requestedExpiry, requestedDate)}
              onClick={() => load(requestedExpiry, requestedDate)}
            >
              Load session
            </button>
          </div>
          <fieldset className="decay-sessions">
            <legend>Select up to four saved sessions</legend>
            {saved.length ? (
              saved.map((item) => {
                const id = sessionKey(item);
                return (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={picked.includes(id)}
                      disabled={!picked.includes(id) && picked.length >= 4}
                      onChange={() =>
                        select(
                          picked.includes(id)
                            ? picked.filter((value) => value !== id)
                            : [...picked, id],
                        )
                      }
                    />
                    {dateLabel(item.date)} · {dateLabel(item.expiry)} expiry ·{" "}
                    {daysToExpiry(item.date, item.expiry)} DTE
                  </label>
                );
              })
            ) : (
              <p>No saved sessions for these strikes.</p>
            )}
          </fieldset>
        </div>
      )}
      {mode === "average" && (
        <p>
          {equivalent.length >= 2
            ? `Averaging ${comparisons.length} saved expiries at ${dte} DTE.`
            : `Average decay needs at least two earlier expiries with these strikes at ${dte} DTE. ${equivalent.length} available.`}
        </p>
      )}
      <p role="status">
        {loading ? "Loading matched option minutes…" : notice || storageNotice}
      </p>
      {comparisons.length > 0 &&
        (mode !== "average" || comparisons.length >= 2) &&
        (!chart || chart.matched < 2 ? (
          <p>
            At least two common IST minutes are needed. Current session has{" "}
            {reference.minutes.length} matched minutes.
          </p>
        ) : (
          <DecayReadout
            key={JSON.stringify([mode, ...comparisons.map(sessionKey)])}
            sessions={[reference, ...comparisons]}
            aligned={chart}
            showAverage={mode === "average"}
          />
        ))}
      <small>
        Matching minutes use the exchange clock in IST. Expiry comparisons use
        calendar days to expiry. Observed fixed pairs are kept in this browser.
      </small>
    </div>
  );
}

type AlignedDecay = NonNullable<ReturnType<typeof alignDecay>>;

function DecayReadout({
  sessions,
  aligned,
  showAverage,
}: {
  sessions: DecaySession[];
  aligned: AlignedDecay;
  showAverage: boolean;
}) {
  const [selected, setSelected] = useState<number>();
  const minute = Math.max(
    aligned.first,
    Math.min(aligned.last, selected ?? aligned.last),
  );
  const point = aligned.points[minute - aligned.first];
  const labels = showAverage
    ? [dateLabel(sessions[0].date), "Earlier expiry average"]
    : sessions.map(
        (session) =>
          `${dateLabel(session.date)} · ${dateLabel(session.expiry)} expiry`,
      );
  const values = showAverage
    ? [point.changes?.[0], point.average]
    : labels.map((_, index) => point.changes?.[index]);
  const chartId = useId();
  const sliderLabel = `Inspect decay at ${timeLabel(minute)} IST`;

  return (
    <div className="decay-readout">
      <p>
        {aligned.matched} aligned minutes · {aligned.missing} gaps · Baseline{" "}
        {timeLabel(aligned.first)} IST
      </p>
      <DecayCanvas
        id={chartId}
        {...{ aligned, minute, showAverage }}
        count={labels.length}
      />
      <label className="decay-scrubber">
        <span>{timeLabel(aligned.first)}</span>
        <input
          type="range"
          min={aligned.first}
          max={aligned.last}
          value={minute}
          onChange={(event) => setSelected(Number(event.target.value))}
          aria-label={sliderLabel}
          aria-controls={chartId}
        />
        <span>{timeLabel(aligned.last)}</span>
      </label>
      <table>
        <caption>Premium decay at {timeLabel(minute)} IST</caption>
        <thead>
          <tr>
            <th scope="col">Session</th>
            <th scope="col">Decay (pts)</th>
          </tr>
        </thead>
        <tbody>
          {labels.map((label, index) => (
            <tr key={label}>
              <th scope="row">
                <i
                  style={{ backgroundColor: colours[index] }}
                  aria-hidden="true"
                />
                {label}
              </th>
              <td>
                {values[index] === undefined
                  ? "Missing"
                  : money(values[index]!)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {showAverage && (
        <details className="decay-sample-list">
          <summary>Sample sessions</summary>
          <ul>
            {sessions.slice(1).map((session) => (
              <li key={sessionKey(session)}>
                {dateLabel(session.date)} · {dateLabel(session.expiry)} expiry ·{" "}
                {session.minutes.length} matched minutes
              </li>
            ))}
          </ul>
        </details>
      )}
      <small>
        Positive decay means the combined premium fell from the common baseline.
        Gaps show minutes missing from at least one session.
      </small>
    </div>
  );
}

function DecayCanvas({
  id,
  aligned,
  minute,
  count,
  showAverage,
}: {
  id: string;
  aligned: AlignedDecay;
  minute: number;
  count: number;
  showAverage: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;

    function draw() {
      if (!element || !ctx) return;
      const width = element.clientWidth,
        height = element.clientHeight;
      if (width < 100 || !height) return;
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      ctx.scale(ratio, ratio);
      const tint = getComputedStyle(element);
      const axis = tint.getPropertyValue("--muted").trim() || "#888";
      const grid = tint.getPropertyValue("--border").trim() || "#555";
      const curveValue = (
        point: AlignedDecay["points"][number],
        series: number,
      ) =>
        showAverage && series === 1 ? point.average : point.changes?.[series];

      let lower = 0,
        upper = 0;
      aligned.points.forEach((point) => {
        for (let i = 0; i < count; i++) {
          const value = curveValue(point, i);
          if (value == null) continue;
          lower = Math.min(lower, value);
          upper = Math.max(upper, value);
        }
      });
      if (lower === upper) {
        lower -= 1;
        upper += 1;
      }
      const left = 52,
        right = width - 12,
        top = 13,
        bottom = height - 9;
      const x = (value: number) =>
        left +
        ((right - left) * (value - aligned.first)) /
          (aligned.last - aligned.first);
      const y = (value: number) =>
        bottom - ((bottom - top) * (value - lower)) / (upper - lower);
      const stroke = (x0: number, y0: number, x1: number, y1: number) => {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      };
      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = grid;
      ctx.fillStyle = axis;
      for (const value of new Set([lower, 0, upper])) {
        stroke(left, y(value), right, y(value));
        ctx.fillText(value.toFixed(1), left - 7, y(value));
      }
      ctx.strokeStyle = axis;
      ctx.setLineDash([3, 4]);
      stroke(x(minute), top, x(minute), bottom);
      ctx.setLineDash([]);

      for (let series = 0; series < count; series++) {
        ctx.strokeStyle = ctx.fillStyle = colours[series];
        ctx.lineWidth = 1.8;
        let last: { x: number; y: number } | undefined;
        for (const point of aligned.points) {
          const value = curveValue(point, series);
          if (value === undefined) {
            last = undefined;
            continue;
          }
          const next = { x: x(point.minute), y: y(value) };
          if (last) stroke(last.x, last.y, next.x, next.y);
          else ctx.fillRect(next.x - 1.5, next.y - 1.5, 3, 3);
          last = next;
        }
      }
    }

    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(element);
    const theme = new MutationObserver(draw);
    const workspace = element.closest(".dark, .light");
    if (workspace)
      theme.observe(workspace, {
        attributes: true,
        attributeFilter: ["class"],
      });
    return () => {
      resize.disconnect();
      theme.disconnect();
    };
  }, [aligned, minute, count, showAverage]);

  return (
    <canvas ref={canvas} id={id} className="decay-canvas" aria-hidden="true" />
  );
}
