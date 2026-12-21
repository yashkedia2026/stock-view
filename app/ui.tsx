import { Dialog } from "radix-ui";
import { Check, Plus, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { market, supabase } from "../lib/account";
import { description, starterSymbols, type Instrument } from "../lib/market";

const localLogos = new Set([...starterSymbols, "TATAMOTORS"]);
const labels = new Map([
  ["GOLD", "Au"],
  ["SILVER", "Ag"],
  ["CRUDEOIL", "Oil"],
  ["NIFTY", "N"],
  ["BANKNIFTY", "BN"],
]);

export function Mark({ item }: { item: Instrument }) {
  const { symbol, segment, kind } = item;
  const [failed, setFailed] = useState("");
  const company =
    segment !== "MCXFO" && kind !== "INDEX" && !labels.has(symbol);
  const show = company && failed !== symbol && /^[A-Z0-9&.-]+$/.test(symbol);
  const src = localLogos.has(symbol)
    ? "/logos/" + symbol + ".png"
    : "https://images.dhan.co/symbol/" + encodeURIComponent(symbol) + ".png";
  const hue = Array.from(symbol).reduce(
    (h, c) => (h * 31 + c.charCodeAt(0)) % 360,
    0,
  );
  return (
    <span
      className="symbol-mark"
      style={{ background: show ? "#fff" : `hsl(${hue} 50% 38%)` }}
      aria-hidden
    >
      {show ? (
        <img
          key={symbol}
          alt=""
          width="40"
          height="40"
          loading="lazy"
          src={src}
          referrerPolicy="no-referrer"
          onError={() => setFailed(symbol)}
        />
      ) : (
        labels.get(symbol) || symbol.slice(0, 2)
      )}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="modal" aria-describedby={undefined}>
          <div className="modal-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="icon">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Finder({
  list,
  choose,
  toggle,
  close,
}: {
  list: Instrument[];
  choose: (x: Instrument) => void;
  toggle: (x: Instrument) => void;
  close: () => void;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("All");
  const [results, setResults] = useState<Instrument[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setMessage("Searching…");
    const timer = setTimeout(() => {
      market<Instrument[]>("search", { q, filter }, abort.signal)
        .then((items) => {
          if (!abort.signal.aborted) {
            setResults(items);
            setMessage("");
          }
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setMessage("Search unavailable. Try again.");
        });
    }, 260);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [q, filter]);
  return (
    <Modal title="Find an instrument" close={close}>
      <label className="finder-input">
        <Search />
        <input
          autoFocus
          aria-label="Search instruments"
          value={q}
          placeholder="Search by stock, contract or strike"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !message && results[0]) choose(results[0]);
          }}
        />
      </label>
      <div className="filters">
        {Object.entries({
          All: "All",
          EQ: "Equities",
          INDEX: "Indices",
          FUT: "Futures",
          OPT: "Options",
          MCX: "MCX",
        }).map(([k, v]) => (
          <button
            className={filter === k ? "selected" : ""}
            key={k}
            onClick={() => setFilter(k)}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="results">
        {message ||
          (!results.length
            ? "No instruments found"
            : results.map((x) => {
                const added = list.some((i) => i.key === x.key);
                return (
                  <div className="result" key={x.key}>
                    <button onClick={() => choose(x)}>
                      <Mark item={x} />
                      <span>
                        <b>{x.symbol}</b>
                        <small>{description(x)}</small>
                      </span>
                      <small>
                        {x.segment === "MCXFO" ? "MCX" : "NSE"} · {x.kind}
                      </small>
                    </button>
                    <button
                      className="icon"
                      onClick={() => toggle(x)}
                      aria-label={(added ? "Remove " : "Add ") + x.symbol}
                    >
                      {added ? <Check /> : <Plus />}
                    </button>
                  </div>
                );
              }))}
      </div>
    </Modal>
  );
}

export function Account({
  close,
  user,
  recovery = false,
  initialMode = "Sign in",
}: {
  close: () => void;
  user?: string;
  recovery?: boolean;
  initialMode?: "Sign in" | "Create account";
}) {
  const [mode, setMode] = useState<string>(
    recovery ? "New password" : initialMode,
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    setBusy(true);
    setMessage("");
    try {
      if (mode === "Reset password") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: location.origin,
        });
        if (error) throw error;
        setMessage("Check your inbox for the reset link.");
      } else if (mode === "New password") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        close();
      } else {
        const { data: result, error } =
          mode === "Create account"
            ? await supabase.auth.signUp({ email, password })
            : await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (result.session) close();
        else setMessage("Check your inbox to confirm your email.");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        !supabase
          ? user
            ? "Local workspace"
            : "Account access unavailable"
          : user && !recovery
            ? "Your account"
            : mode
      }
      close={close}
    >
      {!supabase ? (
        user ? (
          <p>
            Your watchlist and chart settings are saved in this browser. Account
            sync requires a Stock View Supabase connection.
          </p>
        ) : (
          <p>
            Sign in and registration are currently unavailable. Please try again
            later.
          </p>
        )
      ) : user && !recovery ? (
        <>
          <p>{user}</p>
          <button
            className="primary"
            onClick={async () => {
              await supabase?.auth.signOut();
              close();
            }}
          >
            Sign out
          </button>
        </>
      ) : (
        <form className="auth" onSubmit={submit}>
          {mode !== "New password" && (
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
          )}
          {mode !== "Reset password" && (
            <label>
              Password
              <input
                name="password"
                minLength={8}
                type="password"
                required
                autoComplete={
                  mode === "Sign in" ? "current-password" : "new-password"
                }
              />
            </label>
          )}
          {message && <p role="status">{message}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : mode}
          </button>
          <div className="auth-links">
            {(mode === "Sign in"
              ? ["Create account", "Reset password"]
              : ["Sign in"]
            ).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setMessage("");
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </form>
      )}
      {user && !recovery && (
        <small className="mt-5 block border-t border-[var(--border)] pt-3">
          <a
            className="link underline underline-offset-2"
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            TradingView Lightweight Charts™
          </a>
          <br />
          Copyright (c) 2025 TradingView, Inc.
        </small>
      )}
    </Modal>
  );
}
