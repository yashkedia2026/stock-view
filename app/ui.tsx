import { Dialog } from "radix-ui";
import { filters, searchSegments } from "../lib/directory";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Plus,
  Search,
  Star,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { market, supabase } from "../lib/account";
import {
  description,
  commodity,
  type SearchPage,
  starterSymbols,
  exchangeOf,
  exchanges,
  type ExchangeFilter,
  type Instrument,
  expired,
  money,
  nowIST,
  type Quote,
} from "../lib/market";

const localLogos = new Set([...starterSymbols, "TATAMOTORS"]);
const labels = new Map([
  ["GOLD", "Au"],
  ["SILVER", "Ag"],
  ["CRUDEOIL", "Oil"],
  ["NIFTY", "N"],
  ["BANKNIFTY", "BN"],
  ["SENSEX", "SX"],
  ["BANKEX", "BX"],
]);

export function Mark({ item }: { item: Instrument }) {
  const { symbol, segment, kind } = item;
  const [failed, setFailed] = useState("");
  const company =
    !commodity(segment) &&
    kind !== "SGB" &&
    kind !== "INDEX" &&
    !item.indexDerivative &&
    !labels.has(symbol);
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
  anchor,
}: {
  anchor?: HTMLElement | null;
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const rect = anchor?.getBoundingClientRect();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={rect ? "modal finder-anchored" : "modal"}
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            if (anchor?.isConnected) {
              e.preventDefault();
              anchor.focus();
            }
          }}
          style={
            rect
              ? ({
                  "--finder-left": `${Math.max(10, Math.min(rect.left, window.innerWidth - 490))}px`,
                  "--finder-top": `${rect.top < 140 ? Math.max(12, rect.bottom + 6) : 72}px`,
                } as React.CSSProperties)
              : undefined
          }
        >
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
  options = false,
  basket = false,
  membership = false,
  initialQuery = "",
  anchor,
  recent = [],
  favourites,
  onFavourite,
  chooseLocal,
  quotes,
  list,
  choose,
  toggle,
  close,
}: {
  options?: boolean;
  basket?: boolean;
  membership?: boolean;
  initialQuery?: string;
  anchor?: HTMLElement | null;
  recent?: Instrument[];
  favourites?: Instrument[];
  onFavourite?: (item: Instrument) => void;
  chooseLocal?: (x: Instrument) => void;
  quotes?: Record<string, Quote>;
  list: Instrument[];
  choose: (x: Instrument) => void;
  toggle: (x: Instrument) => void;
  close: () => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [exchange, setExchange] = useState<ExchangeFilter>("All");
  const [filter, setFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SearchPage>();
  const [message, setMessage] = useState("Searching…");
  const [retry, scheduleRetry] = useState(0);
  const [highlightIndex, highlight] = useState<number>();
  const resultId = useId();
  const resultRefs = useRef<(HTMLDivElement | null)[]>([]);
  const favOnly = filter === "favourites";
  const visibleLocal = (items: Instrument[]) =>
    items.filter(
      (item) =>
        !expired(item) &&
        !item.unavailable &&
        (exchange === "All" || item.segment.startsWith(exchange)) &&
        (!q.trim() ||
          [item.symbol, item.name, item.segment]
            .join(" ")
            .toLowerCase()
            .includes(q.trim().toLowerCase())),
    );
  const recents =
    !favOnly && !q.trim() && filter === "All" ? visibleLocal(recent) : [];
  const results = favOnly
    ? visibleLocal(favourites ?? [])
    : message
      ? []
      : (data?.items ?? []).filter(
          (item) => !recents.some((i) => i.key === item.key),
        );
  const choices = [...recents, ...results];
  function chooseAt(index: number) {
    const item = choices[index];
    if (!item) return;
    if ((favOnly || index < recents.length) && chooseLocal) chooseLocal(item);
    else choose(item);
  }
  useEffect(() => {
    if (highlightIndex != null)
      resultRefs.current[highlightIndex]?.scrollIntoView({ block: "nearest" });
  }, [highlightIndex]);
  useEffect(() => {
    highlight(undefined);
    if (favOnly) {
      setMessage("");
      return;
    }
    const abort = new AbortController();
    setMessage("Searching…");
    const timer = setTimeout(() => {
      market<SearchPage>(
        "search",
        {
          q,
          filter,
          exchange,
          page: String(page),
          options: options ? "1" : "0",
        },
        abort.signal,
      )
        .then((items) => {
          if (!abort.signal.aborted) {
            setData(items);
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
  }, [q, filter, exchange, page, options, retry, favOnly]);
  return (
    <Modal
      title={
        basket
          ? "Add to basket · " + list.length + " selected"
          : options
            ? "Options underlyings"
            : "Find an instrument"
      }
      close={close}
      anchor={anchor}
    >
      <label className="finder-input">
        <Search />
        <input
          autoFocus
          aria-label="Search instruments"
          aria-controls={resultId}
          aria-activedescendant={
            highlightIndex != null ? resultId + "-" + highlightIndex : undefined
          }
          value={q}
          placeholder={
            options
              ? "Search indices, stocks or commodities"
              : "Symbol, ISIN, BSE code or strike"
          }
          maxLength={64}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !choices.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              highlight((index) =>
                index == null
                  ? step === 1
                    ? 0
                    : choices.length - 1
                  : (index + step + choices.length) % choices.length,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              chooseAt(highlightIndex ?? 0);
            }
          }}
        />
      </label>
      <div
        className="filters exchange-choices"
        role="group"
        aria-label="Exchange"
      >
        {exchanges.map((value) => (
          <button
            key={value}
            className={exchange === value ? "selected" : ""}
            aria-pressed={exchange === value}
            onClick={() => {
              setExchange(value);
              setPage(1);
              if (!favOnly && !searchSegments(filter, value).length)
                setFilter("All");
            }}
          >
            {value}
          </button>
        ))}
      </div>
      <div
        className="filters instrument-choices"
        role="group"
        aria-label="Instrument type"
      >
        {Object.entries(filters)
          .filter(([k]) => !options || ["All", "INDEX", "EQ", "CO"].includes(k))
          .map(([k, v]) => (
            <button
              aria-pressed={filter === k}
              disabled={!searchSegments(k, exchange).length}
              className={filter === k ? "selected" : ""}
              key={k}
              onClick={() => {
                setFilter(k);
                setPage(1);
              }}
            >
              {v}
            </button>
          ))}
        {favourites && (
          <button
            aria-pressed={favOnly}
            className={favOnly ? "selected" : ""}
            onClick={() => setFilter("favourites")}
          >
            Favourites
          </button>
        )}
      </div>
      {!favOnly && !message && data && (
        <div className="finder-pages">
          <small role="status">
            {data.total.toLocaleString("en-IN")}{" "}
            {filter === "INDEX"
              ? data.total === 1
                ? "index"
                : "indices"
              : data.total === 1
                ? "result"
                : "results"}
            {exchange === "All" ? "" : " on " + exchange}
          </small>
          {data.pages > 1 && (
            <form
              key={data.page}
              onSubmit={(e) => {
                e.preventDefault();
                setPage(Number(new FormData(e.currentTarget).get("page")));
              }}
            >
              <button
                type="button"
                className="icon"
                aria-label="Previous page"
                disabled={data.page === 1}
                onClick={() => setPage(data.page - 1)}
              >
                <ChevronLeft />
              </button>
              <input
                aria-label="Page number"
                type="number"
                inputMode="numeric"
                required
                name="page"
                min="1"
                max={data.pages}
                defaultValue={data.page}
                onFocus={(e) => e.target.select()}
              />
              <span>of {data.pages}</span>
              <button
                type="button"
                className="icon"
                aria-label="Next page"
                disabled={data.page === data.pages}
                onClick={() => setPage(data.page + 1)}
              >
                <ChevronRight />
              </button>
            </form>
          )}
        </div>
      )}
      {!favOnly && !message && data?.partial && (
        <small role="alert">
          Partial results. Some exchange data is unavailable.
        </small>
      )}
      <div className="results" id={resultId}>
        {choices.map((x, index) => {
          const added = list.some((i) => i.key === x.key);
          const starred = favourites?.some((i) => i.key === x.key);
          const quote = quotes?.[x.key];
          const freshPrice = quote && Math.abs(nowIST() - quote.updated) <= 90;
          return (
            <div className="finder-entry" key={x.key}>
              {index === 0 && recents.length > 0 && (
                <div className="finder-heading">Recent instruments</div>
              )}
              {recents.length > 0 && index === recents.length && (
                <div className="finder-heading">Search results</div>
              )}
              <div
                className={
                  "result" + (index === highlightIndex ? " keyboard-focus" : "")
                }
                id={resultId + "-" + index}
                ref={(node) => {
                  resultRefs.current[index] = node;
                }}
              >
                <button type="button" onClick={() => chooseAt(index)}>
                  <Mark item={x} />
                  <span className="result-name">
                    <b>{x.symbol}</b>
                    <small title={description(x)}>
                      {x.segment === "BSECM" && x.kind === "EQ"
                        ? x.key.slice(6) + " · "
                        : ""}
                      {description(x)}
                    </small>
                  </span>
                  <small>
                    {freshPrice && <span>{money(quote.price)} · </span>}
                    <span className="exchange-tag">
                      {exchangeOf(x.segment)}
                    </span>{" "}
                    {x.kind}
                  </small>
                </button>
                {onFavourite && (
                  <button
                    type="button"
                    className="icon finder-favourite"
                    onClick={() => onFavourite(x)}
                    aria-pressed={starred === true}
                    aria-label={
                      (starred ? "Unfavourite " : "Favourite ") +
                      x.symbol +
                      " " +
                      exchangeOf(x.segment)
                    }
                  >
                    <Star fill={starred ? "currentColor" : "none"} />
                  </button>
                )}
                {(basket || membership || !onFavourite) && (
                  <button
                    type="button"
                    className="icon"
                    onClick={() => toggle(x)}
                    aria-label={
                      (added ? "Remove " : "Add ") +
                      x.symbol +
                      " " +
                      exchangeOf(x.segment) +
                      " " +
                      description(x)
                    }
                  >
                    {added ? <Check /> : <Plus />}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!favOnly && message && (
          <p role="status" className="finder-heading">
            {message.startsWith("Search unavailable") ? (
              <>
                Search unavailable.{" "}
                <button
                  className="link"
                  onClick={() => scheduleRetry((n) => n + 1)}
                >
                  Retry
                </button>
              </>
            ) : (
              message
            )}
          </p>
        )}
        {(favOnly || !message) && choices.length === 0 && (
          <p className="finder-heading">
            {favOnly ? "No matching favourites" : "No instruments found"}
          </p>
        )}
      </div>
    </Modal>
  );
}

export function Account({
  children,
  close,
  user,
  recovery = false,
  initialMode = "Sign in",
}: {
  close: () => void;
  user?: string;
  children?: React.ReactNode;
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
      {children}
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
