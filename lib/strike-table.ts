import type { Quote } from "./market";
import type { InterestMap } from "./open-interest";
import type { Strike } from "./option-chain";

export const STRIKE_RADIUS = 5;
export const STRIKE_QUOTE_AGE = 15;
export const STRIKE_QUOTE_SKEW = 6;
export const STRIKE_OI_AGE = 75;

export type PairedStrike = Strike & { CE: string; PE: string };

export function pairedStrikes(strikes: readonly Strike[]): PairedStrike[] {
  return strikes
    .filter((strike): strike is PairedStrike => !!strike.CE && !!strike.PE)
    .sort((a, b) => a.strike - b.strike);
}

export function strikeWindow(
  strikes: readonly PairedStrike[],
  centre: number | undefined,
): PairedStrike[] {
  if (centre == null || !Number.isFinite(centre)) return [];
  const index = strikes.findIndex((strike) => strike.strike === centre);
  return index < 0
    ? []
    : strikes.slice(
        Math.max(0, index - STRIKE_RADIUS),
        index + STRIKE_RADIUS + 1,
      );
}

export function strikeKeys(
  strikes: readonly PairedStrike[],
  excluded: readonly string[] = [],
) {
  return [...new Set(strikes.flatMap((strike) => [strike.CE, strike.PE]))]
    .filter((key) => !excluded.includes(key))
    .sort()
    .join(",");
}

function fresh(stamp: number, now: number, age: number) {
  return (
    Number.isFinite(stamp) &&
    stamp > 0 &&
    Math.floor(stamp / 86400) === Math.floor(now / 86400) &&
    stamp <= now + 2 &&
    now - stamp <= age
  );
}

type Leg = {
  price?: number;
  delayed?: boolean;
  interest?: number;
  oiTime?: number;
};
export type StrikeTableRow = {
  strike: number;
  call: Leg;
  put: Leg;
  premium?: number;
  mismatch?: boolean;
};

export function strikeRows(
  strikes: readonly PairedStrike[],
  quotes: Readonly<Record<string, Quote>>,
  interest: Readonly<InterestMap>,
  now: number,
): StrikeTableRow[] {
  return strikes.map(({ strike, CE, PE }) => {
    function leg(key: string): Leg {
      const quote = quotes[key];
      const oi = interest[key];
      const validPrice = Number.isFinite(quote?.price) && quote.price > 0;
      const validOi = Number.isSafeInteger(oi?.value) && oi.value >= 0;
      const freshQuote =
        validPrice && fresh(quote.updated, now, STRIKE_QUOTE_AGE);
      const freshOi = validOi && fresh(oi.updated, now, STRIKE_OI_AGE);
      return {
        price: freshQuote ? quote.price : undefined,
        delayed: validPrice && !freshQuote,
        interest: freshOi ? oi.value : undefined,
        oiTime: freshOi ? oi.updated : undefined,
      };
    }
    const call = leg(CE);
    const put = leg(PE);
    const paired = call.price != null && put.price != null;
    const mismatch =
      paired &&
      Math.abs(quotes[CE].updated - quotes[PE].updated) > STRIKE_QUOTE_SKEW;
    return {
      strike,
      call,
      put,
      mismatch,
      premium: paired && !mismatch ? call.price! + put.price! : undefined,
    };
  });
}

export function strikeExtremes(
  rows: readonly StrikeTableRow[],
  count: (value?: number) => number | undefined,
) {
  const values = rows.flatMap((row) => row.premium ?? []);
  const callOi = rows.flatMap((row) => count(row.call.interest) ?? []);
  const putOi = rows.flatMap((row) => count(row.put.interest) ?? []);
  return {
    min: values.length ? Math.min(...values) : undefined,
    maxCall: callOi.length ? Math.max(...callOi) : undefined,
    maxPut: putOi.length ? Math.max(...putOi) : undefined,
  };
}

export function atMinimum(
  value: number | undefined,
  minimum: number | undefined,
) {
  return value != null && minimum != null && Math.abs(value - minimum) < 1e-8;
}
