import type { Instrument } from "./market";

export type OpenInterest = { value: number; updated: number };
export type InterestMap = Record<string, OpenInterest>;

export function hasOpenInterest(item: Instrument) {
  return (
    (item.segment === "NSEFO" ||
      item.segment === "BSEFO" ||
      item.segment === "NSECO" ||
      item.segment === "MCXFO") &&
    (item.kind === "FUT" || item.kind === "CE" || item.kind === "PE")
  );
}

// XTS 1510 can return a mix of JSON strings and objects. Only accept
// contract OI for requested segment/id pairs, never the underlying total.
export function parseOpenInterest(
  rows: unknown[],
  keys: string[],
): InterestMap {
  const out: InterestMap = {};
  for (const row of rows) {
    let raw;
    try {
      raw = typeof row === "string" ? JSON.parse(row) : row;
    } catch {
      continue;
    }
    const segment = Number(raw?.ExchangeSegment);
    if (segment !== 2 && segment !== 4 && segment !== 12 && segment !== 51)
      continue;
    const key =
      (segment === 2
        ? "NSEFO-"
        : segment === 12
          ? "BSEFO-"
          : segment === 4
            ? "NSECO-"
            : "MCXFO-") + raw.ExchangeInstrumentID;
    if (!keys.includes(key)) continue;
    const oi = raw.OpenInterest;
    if (typeof oi !== "number" && !(typeof oi === "string" && /^\d+$/.test(oi)))
      continue;
    const value = Number(oi);
    if (!Number.isSafeInteger(value) || value < 0) continue;
    // Match StockView's IST clock. NSE uses the 1980 epoch, BSE and MCX use 1970.
    const stamp = Number(raw.ExchangeTimeStamp);
    const updated =
      Number.isSafeInteger(stamp) && stamp > 0 && stamp < 10_000_000_000
        ? stamp + (segment === 2 || segment === 4 ? 315532800 : 0)
        : 0;
    if (!out[key] || updated >= out[key].updated) out[key] = { value, updated };
  }
  return out;
}
