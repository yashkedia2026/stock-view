import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import { impliedGreeks, type ChainRow } from "../lib/option-chain";
import { money } from "../lib/market";

const columns = ["IV", "Delta", "Gamma", "Theta/day", "Vega/1%"];
const callColumns = [...columns].reverse();

function LegCells({
  leg,
  call,
}: {
  leg: ReturnType<typeof impliedGreeks>;
  call?: boolean;
}) {
  const values = [
    leg ? leg.iv.toFixed(2) + "%" : "—",
    leg?.delta.toFixed(3),
    leg?.gamma.toFixed(5),
    leg?.theta.toFixed(3),
    leg?.vega.toFixed(3),
  ];
  if (call) values.reverse();
  return values.map((value, i) => <td key={i}>{value ?? "—"}</td>);
}

export function GreeksPanel({
  rows,
  atm,
  reference,
  future,
  rate,
  years,
  open,
  setOpen,
}: {
  rows: ChainRow[];
  atm?: number;
  reference?: number;
  future: boolean;
  rate: number;
  years: number;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const id = useId();
  const unavailable =
    years <= 0
      ? "This expiry has ended."
      : !reference
        ? "Underlying price unavailable for this time."
        : !rows.length
          ? "No strikes to display."
          : undefined;
  const viewport = useRef<HTMLDivElement>(null);
  const atmIndex = rows.findIndex((r) => r.strike === atm);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    // Keep both legs' IV and delta next to the strike on narrow screens.
    const center = () => {
      node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
      const row = node.querySelector("tbody .oi-atm");
      if (row) {
        const header = node.querySelector("thead")!.clientHeight;
        node.scrollTop +=
          row.getBoundingClientRect().top -
          node.getBoundingClientRect().top -
          (node.clientHeight + header - row.clientHeight) / 2;
      }
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, atmIndex, rows.length, unavailable]);
  return (
    <section className="oi-greeks">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>Option Greeks</span>
        <small>IV by strike</small>
        <ChevronDown aria-hidden />
      </button>
      <div hidden={!open} id={id}>
        {unavailable ? (
          <p>{unavailable}</p>
        ) : (
          open && (
            <>
              <p>
                {future ? "Black-76 · Future" : "Black–Scholes · Spot"}{" "}
                {money(reference!)} · Rate {rate}% · Each leg uses IV implied by
                its premium. A dash means the price is missing or outside model
                bounds.
              </p>
              <div
                ref={viewport}
                className="oi-greeks-scroll"
                tabIndex={0}
                role="region"
                aria-label="Scroll option Greeks"
              >
                <table aria-label="Estimated option Greeks per underlying unit">
                  <thead>
                    <tr>
                      <th colSpan={5} scope="colgroup" className="rise">
                        Calls (CE)
                      </th>
                      <th rowSpan={2} scope="col">
                        Strike
                      </th>
                      <th colSpan={5} scope="colgroup" className="fall">
                        Puts (PE)
                      </th>
                    </tr>
                    <tr>
                      {[...callColumns, ...columns].map((name, i) => (
                        <th key={i} scope="col">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ strike, call, put }) => (
                      <tr
                        key={strike}
                        className={strike === atm ? "oi-atm" : undefined}
                      >
                        <LegCells
                          call
                          leg={impliedGreeks(
                            "call",
                            call.price,
                            reference,
                            strike,
                            years,
                            rate,
                            future,
                          )}
                        />
                        <th scope="row">
                          {strike.toLocaleString("en-IN")}
                          {strike === atm && <small>ATM</small>}
                        </th>
                        <LegCells
                          leg={impliedGreeks(
                            "put",
                            put.price,
                            reference,
                            strike,
                            years,
                            rate,
                            future,
                          )}
                        />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
      </div>
    </section>
  );
}
