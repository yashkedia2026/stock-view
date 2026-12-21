import { useRef } from "react";
import { filters as instrumentFilters, searchSegments } from "../lib/directory";
import { exchanges, type ExchangeFilter } from "../lib/market";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Funnel,
  Search,
  X,
} from "lucide-react";
import { Popover } from "radix-ui";
import {
  columns,
  initialView,
  movements,
  nextSort,
  types,
  type Column,
  type WatchView,
} from "../lib/watchlist";

function available(type: WatchView["type"], exchange: ExchangeFilter) {
  const key = Object.entries(instrumentFilters).find(
    ([, label]) => label === type,
  )?.[0];
  return !key || searchSegments(key, exchange).length > 0;
}

type Props = {
  view: WatchView;
  onChange: (view: WatchView) => void;
  sectors: string[];
};

export function WatchControls({ view, onChange, sectors }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const filters = [
    { key: "exchange", label: view.exchange === "All" ? "" : view.exchange },
    { key: "type", label: view.type === "All" ? "" : view.type },
    { key: "sector", label: view.sector },
    { key: "movement", label: view.movement === "All" ? "" : view.movement },
  ] as const;
  const active = filters.filter((filter) => filter.label);
  function change(patch: Partial<WatchView>) {
    onChange({ ...view, ...patch });
  }
  function clearQuery() {
    change({ query: "" });
    input.current?.focus();
  }
  return (
    <>
      <div className="watch-tools">
        <div className="watch-search">
          <Search aria-hidden="true" />
          <input
            ref={input}
            aria-label="Search watchlist"
            autoComplete="off"
            placeholder="Search watchlist"
            value={view.query}
            onChange={(e) => change({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape" && view.query) {
                e.stopPropagation();
                clearQuery();
              }
            }}
          />
          {view.query && (
            <button aria-label="Clear watchlist search" onClick={clearQuery}>
              <X />
            </button>
          )}
        </div>
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              className={"watch-filter" + (active.length ? " selected" : "")}
              aria-label="Filter watchlist"
            >
              <Funnel aria-hidden="true" /> Filters
              {active.length > 0 && <b>{active.length}</b>}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="menu watch-menu"
              aria-label="Watchlist filters"
              align="end"
              sideOffset={7}
              collisionPadding={10}
              onEscapeKeyDown={(e) => e.stopPropagation()}
            >
              <div className="watch-filter-title">
                <b>Watchlist filters</b>
                <button
                  className="link"
                  disabled={!active.length}
                  onClick={() =>
                    change({
                      exchange: "All",
                      type: "All",
                      sector: "",
                      movement: "All",
                    })
                  }
                >
                  Reset filters
                </button>
              </div>
              <fieldset>
                <legend>Exchange</legend>
                <div className="watch-choices venues">
                  {exchanges.map((exchange) => (
                    <button
                      key={exchange}
                      aria-pressed={view.exchange === exchange}
                      onClick={() =>
                        change({
                          exchange,
                          ...(!available(view.type, exchange)
                            ? { type: "All" as const }
                            : {}),
                        })
                      }
                    >
                      {exchange}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>Instrument type</legend>
                <div className="watch-choices instrument-types">
                  {types.map((type) => (
                    <button
                      key={type}
                      disabled={!available(type, view.exchange)}
                      aria-pressed={view.type === type}
                      onClick={() => change({ type })}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="watch-sector">
                Sector
                <select
                  value={view.sector}
                  onChange={(e) => change({ sector: e.target.value })}
                >
                  <option value="">All sectors</option>
                  {sectors.map((sector) => (
                    <option key={sector}>{sector}</option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>Price movement</legend>
                <div className="watch-choices movement">
                  {movements.map((movement) => (
                    <button
                      key={movement}
                      onClick={() => change({ movement })}
                      aria-pressed={view.movement === movement}
                    >
                      {movement}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Popover.Close className="primary">Done</Popover.Close>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
      {active.length > 0 && (
        <div className="watch-chips">
          {active.map(({ key, label }) => (
            <button
              key={key}
              aria-label={"Remove " + label + " filter"}
              onClick={() => change({ [key]: initialView[key] })}
            >
              <span>{label}</span>
              <X aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      <div className="columns">
        {(Object.keys(columns) as Column[]).map((column) => {
          const current =
            view.sort?.column === column ? view.sort.direction : null;
          const next = nextSort(view.sort, column);
          const Icon =
            current === "asc"
              ? ArrowUp
              : current === "desc"
                ? ArrowDown
                : ArrowUpDown;
          const title = !next
            ? "Restore saved order"
            : column === "symbol"
              ? next.direction === "asc"
                ? "A to Z"
                : "Z to A"
              : next.direction === "desc"
                ? "Highest first"
                : "Lowest first";
          return (
            <button
              key={column}
              title={title}
              aria-pressed={!!current}
              aria-label={
                columns[column] +
                (current
                  ? current === "asc"
                    ? ", ascending"
                    : ", descending"
                  : "")
              }
              onClick={() => change({ sort: next })}
            >
              {columns[column]}
              <Icon aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </>
  );
}
