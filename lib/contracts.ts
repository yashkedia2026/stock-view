import type { Instrument, DerivativeSegment, Workspace } from "./market";

export function parseDerivative(
  fields: string[],
  segment: DerivativeSegment,
  today: string,
): Instrument | undefined {
  const [market, id, type, symbol, name, series] = fields;
  if (market !== segment || !/^\d+$/.test(id) || !symbol || !series) return;

  // XTS uses the same FUTSTK/FUTIDX series for outrights (1) and spreads (4).
  // A spread's first leg can have the same expiry as the requested future.
  const bse = segment === "BSEFO";
  const future =
    type === "1" &&
    (bse ? ["IF", "SF"].includes(series) : series.startsWith("FUT"));
  const option =
    type === "2" &&
    (bse ? ["IO", "SO"].includes(series) : series.startsWith("OPT"));
  if (!future && !option) return;

  const position = fields.findIndex(
    (value, index) => index >= 14 && /^20\d\d-\d\d-\d\d/.test(value),
  );
  if (position < 0) return;
  const expiry = fields[position].slice(0, 10);
  if (expiry < today) return;
  const contract = {
    key: segment + "-" + id,
    symbol,
    segment,
    name,
    expiry,
    contractId: fields[7],
    underlyingId: fields[14],
    indexDerivative: bse ? series.startsWith("I") : series.endsWith("IDX"),
    lotSize:
      /^\d+$/.test(fields[12]) &&
      Number.isSafeInteger(+fields[12]) &&
      +fields[12] > 0
        ? +fields[12]
        : undefined,
  };
  if (future) return { ...contract, kind: "FUT", instrumentType: 1 };

  const side = fields[position + 2];
  const kind = ["3", "CE", "CALL"].includes(side)
    ? "CE"
    : ["4", "PE", "PUT"].includes(side)
      ? "PE"
      : undefined;
  const strike = Number(fields[position + 1]);
  if (!kind || !Number.isFinite(strike)) return;
  return { ...contract, kind, strike, instrumentType: 2 };
}

// Older workspaces stored spreads as FUT. Verify those selections before
// subscribing to quotes or requesting history. Never roll to a different expiry.
export async function restoreFutures(
  state: Workspace,
  today: string,
  lookup: (
    segment: DerivativeSegment,
    symbols: string[],
  ) => Promise<Instrument[]>,
): Promise<Workspace> {
  const pending = [state.active, ...state.list].filter(
    (item) =>
      item.kind === "FUT" &&
      item.instrumentType !== 1 &&
      item.segment !== "NSECM" &&
      item.segment !== "BSECM" &&
      item.expiry &&
      item.expiry >= today,
  );
  if (!pending.length) return state;

  const replacements = new Map<Instrument, Instrument>();
  for (const segment of ["NSEFO", "BSEFO", "MCXFO", "NSECO"] as const) {
    const items = pending.filter((item) => item.segment === segment);
    if (!items.length) continue;
    const symbols = [...new Set(items.map((item) => item.symbol))];
    const futures = await lookup(segment, symbols);
    for (const item of items) {
      const matches = futures.filter(
        (candidate) =>
          candidate.kind === "FUT" &&
          candidate.instrumentType === 1 &&
          candidate.segment === segment &&
          candidate.symbol === item.symbol &&
          candidate.expiry === item.expiry,
      );
      const match =
        matches.find((candidate) => candidate.key === item.key) ??
        (matches.length === 1 ? matches[0] : undefined);
      replacements.set(item, match ?? { ...item, unavailable: true });
    }
  }
  const resolve = (item: Instrument) => replacements.get(item) ?? item;
  const list = new Map<string, Instrument>();
  for (const item of state.list) {
    const resolved = resolve(item);
    list.set(resolved.key, resolved);
  }
  return { ...state, active: resolve(state.active), list: [...list.values()] };
}
