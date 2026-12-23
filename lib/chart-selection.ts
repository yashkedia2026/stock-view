import type { Instrument, Workspace } from "./market";
import type { Layout } from "./premium";

export type ChartView = "price" | "oi" | "straddle";
export type ChartSelection = {
  linked?: boolean;
  views?: Partial<Record<ChartView, Instrument>>;
  optionSource?: string;
  optionInstrument?: Instrument;
  premium?: { layout: Layout; time?: number };
  oi?: { instrumentKey: string; expiry?: string; time?: number };
  favourites?: Instrument[];
  recent?: Instrument[];
  optionsRecent?: Instrument[];
  watchlistOpen?: boolean;
  shortcutsCollapsed?: boolean;
};

export function remember(items: Instrument[] | undefined, item: Instrument) {
  return [item, ...(items ?? []).filter((i) => i.key !== item.key)].slice(
    0,
    15,
  );
}

export function selectChart(
  state: Workspace,
  view: ChartView,
  item: Instrument,
  optionReady = false,
): Workspace {
  const selection = state.selection ?? {};
  const linked = selection.linked !== false;
  const views = { ...selection.views, [view]: item };
  return {
    ...state,
    active: linked ? item : state.active,
    selection: {
      ...selection,
      recent: remember(selection.recent, item),
      views,
      ...(optionReady
        ? {
            optionSource: item.key,
            optionInstrument: item,
            optionsRecent: remember(selection.optionsRecent, item),
          }
        : {}),
    },
  };
}

export function toggleChartLink(
  state: Workspace,
  view: ChartView,
  item: Instrument,
): Workspace {
  const selection = state.selection ?? {};
  const linking = selection.linked === false;
  if (linking) {
    return selectChart(
      { ...state, selection: { ...selection, linked: true } },
      view,
      item,
      view !== "price",
    );
  }
  return {
    ...state,
    selection: {
      ...selection,
      linked: false,
      views: {
        price: state.active,
        oi: selection.optionInstrument ?? selection.views?.oi,
        straddle: selection.optionInstrument ?? selection.views?.straddle,
        [view]: item,
      },
    },
  };
}

export function matchesUnderlying(
  source: Instrument,
  result: Instrument,
  derivativeSegment: string,
) {
  const sameUnderlying =
    source.underlyingId &&
    source.underlyingId !== "-1" &&
    result.contractId === source.underlyingId;
  if (derivativeSegment === "MCXFO" || derivativeSegment === "NSECO") {
    return Boolean(result.segment === derivativeSegment && sameUnderlying);
  }
  const cash = derivativeSegment === "NSEFO" ? "NSECM" : "BSECM";
  return (
    result.segment === cash &&
    (sameUnderlying || source.symbol === result.symbol) &&
    (source.indexDerivative ? result.kind === "INDEX" : result.kind === "EQ")
  );
}
