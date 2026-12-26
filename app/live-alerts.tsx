import { useEffect, useRef, useState } from "react";
import { alertReading, recordSample, type PairRule } from "../lib/pair-alert";
import type { Sample, Layout } from "../lib/premium";
import { fmt, signed } from "./premium-plot";

export const stamp = (t: number) =>
  new Date(t * 1000).toISOString().slice(11, 19);
type Event = { id: string; message: string; sample: Sample };
type Props = {
  user: string;
  layout: Layout;
  sample?: Sample;
  expanded: boolean;
  open: (s: Sample) => void;
  notify: (
    id: string,
    message: string,
    time: number,
    audible?: boolean,
  ) => void;
};
function read<T>(key: string): T[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
function describe(r: PairRule) {
  return [
    r.source,
    r.mode,
    fmt(r.threshold) + (r.percent ? "%" : " pts"),
    r.mode === "Rise" || r.mode === "Fall" ? "over " + r.minutes + "m" : "",
    r.note,
  ]
    .filter(Boolean)
    .join(" ");
}
export function LiveAlerts({
  user,
  layout,
  sample,
  expanded,
  open,
  notify,
}: Props) {
  const prefix = [
    "pair-alerts",
    user,
    layout.instrumentKey ?? layout.symbol,
    layout.expiry,
    layout.call,
    layout.put,
    layout.follow,
  ].join("/");
  // The last storage segment used to be the optional synthetic ATM setting.
  // Keep existing synthetic rules. Bring old spot thresholds across disarmed.
  const key = prefix + "/" + layout.follow;
  const legacy = prefix + "/" + !layout.follow;
  const [rules, setRules] = useState(() => {
    const saved = read<PairRule>(key);
    try {
      if (localStorage.getItem(key) != null) return saved;
    } catch {
      return saved;
    }
    const prior = read<PairRule>(legacy);
    return layout.follow ? prior.map((r) => ({ ...r, enabled: false })) : prior;
  });
  const [events, setEvents] = useState(() => read<Event>(key + "/history"));
  const [mode, setMode] = useState<PairRule["mode"]>("Above");
  const [source, setSource] = useState<PairRule["source"]>("Premium");
  const [percent, setPercent] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [sound, setSound] = useState(true);
  const [added, setAdded] = useState("");
  const samples = useRef<Sample[]>([]),
    previous = useRef(new Map<string, boolean>());
  const spike = mode === "Rise" || mode === "Fall";
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(rules));
      localStorage.setItem(key + "/history", JSON.stringify(events));
    } catch {}
  }, [key, rules, events]);
  useEffect(() => {
    if (!sample || document.hidden) {
      samples.current = [];
      previous.current.clear();
      return;
    }
    const history = samples.current;
    if (!recordSample(history, sample)) return;
    if (history.length === 1) previous.current.clear();
    for (const rule of rules) {
      if (!rule.enabled) continue;
      const reading = alertReading(rule, history);
      if (!reading) continue;
      const wasHit = previous.current.get(rule.id) ?? reading.previous;
      previous.current.set(rule.id, reading.hit);
      if (wasHit !== false || !reading.hit) continue;
      const { base, end } = reading;
      const message =
        layout.symbol +
        " · " +
        layout.expiry +
        " · " +
        end.call +
        " CE / " +
        end.put +
        " PE · " +
        describe(rule) +
        " · " +
        stamp(base.time) +
        " " +
        fmt(base.premium) +
        " → " +
        stamp(end.time) +
        " " +
        fmt(end.premium) +
        " IST · Δ " +
        signed(end.premium - base.premium) +
        " · CE " +
        signed(end.ce.price - base.ce.price) +
        " · PE " +
        signed(end.pe.price - base.pe.price);
      notify(rule.id, message, end.time, rule.sound);
      setEvents((old) =>
        [{ id: rule.id, message, sample: end }, ...old].slice(0, 50),
      );
      if (!rule.repeat)
        setRules((old) =>
          old.map((r) => (r.id === rule.id ? { ...r, enabled: false } : r)),
        );
    }
  }, [sample, rules, notify, layout.symbol, layout.expiry]);
  return (
    <section className="live-alerts premium-tools" hidden={!expanded}>
      <h3>
        Live pair alerts{" "}
        <small role="status">
          {sample ? "Foreground only" : "Paused"} ·{" "}
          {rules.filter((r) => r.enabled).length} armed
        </small>
      </h3>
      <form
        className="premium-actions"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const rule: PairRule = {
            id: crypto.randomUUID(),
            source,
            mode,
            threshold: Number(data.get("threshold")),
            minutes: Number(data.get("minutes") ?? 1),
            sound,
            repeat,
            enabled: true,
            percent: spike && percent,
            note: String(data.get("note") ?? "").trim(),
          };
          setRules((old) => [rule, ...old]);
          setAdded(describe(rule) + " added");
        }}
      >
        <select
          aria-label="Alert source"
          value={source}
          onChange={(e) => setSource(e.target.value as PairRule["source"])}
        >
          {["Premium", "CE", "PE"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Alert condition"
          value={mode}
          onChange={(e) => setMode(e.target.value as PairRule["mode"])}
        >
          {["Above", "Below", "Rise", "Fall"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          name="threshold"
          type="number"
          placeholder="Level"
          min="0.000001"
          step="any"
          required
          aria-label="Alert level"
        />
        {spike && (
          <>
            <select
              aria-label="Move units"
              value={percent ? "%" : "pts"}
              onChange={(e) => setPercent(e.target.value === "%")}
            >
              <option>pts</option>
              <option>%</option>
            </select>
            <label>
              over{" "}
              <input
                name="minutes"
                aria-label="Alert window minutes"
                type="number"
                defaultValue="5"
                min="1"
                max="375"
                required
              />
              min
            </label>
          </>
        )}
        <button type="submit">Set alert</button>
        <label>
          <input
            type="checkbox"
            checked={sound}
            onChange={() => setSound(!sound)}
          />{" "}
          Sound
        </label>
        <label>
          <input
            type="checkbox"
            checked={repeat}
            onChange={() => setRepeat(!repeat)}
          />{" "}
          Re-arm after reset
        </label>
        <input
          aria-label="Alert note"
          name="note"
          placeholder="Optional note"
          maxLength={80}
        />
        {added && <small role="status">{added}</small>}
      </form>
      <div>
        <p>
          One alert per crossing. Spike windows use uninterrupted live samples.
          Leaving this pair pauses monitoring.
        </p>
        {rules.map((r) => (
          <div className="premium-actions" key={r.id}>
            {describe(r)} {r.repeat ? " · Repeats" : ""}
            <button
              onClick={() => {
                previous.current.delete(r.id);
                setRules(
                  rules.map((a) =>
                    a.id === r.id ? { ...r, enabled: !r.enabled } : a,
                  ),
                );
                setAdded("");
              }}
            >
              {r.enabled ? "Disable" : "Rearm"}
            </button>
            <button
              onClick={() => {
                setRules(rules.filter((a) => a.id !== r.id));
                setAdded("");
              }}
            >
              Remove
            </button>
          </div>
        ))}
        {events.length > 0 && <h3>Sampled crossings</h3>}
        {events.map((e) => (
          <button
            className="alert-crossing"
            key={e.id + e.sample.time}
            onClick={() => open(e.sample)}
            title={e.message}
          >
            <span>
              {stamp(e.sample.time)} IST · {e.sample.call} CE / {e.sample.put}{" "}
              PE
            </span>
            <strong>{fmt(e.sample.premium)} pts</strong>
            <small>{e.message}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
