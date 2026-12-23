import type { Instrument } from "./market";
import type { Leg } from "./option-chain";

export type CountUnit = "Qty" | "Lots";
export type NumberStyle = "Indian" | "International" | "Absolute";
export type DisplaySettings = {
  unit: CountUnit;
  format: NumberStyle;
  percentChange: boolean;
};
export function preferences(saved?: Partial<DisplaySettings>): DisplaySettings {
  return {
    unit: saved?.unit === "Lots" ? "Lots" : "Qty",
    format:
      saved?.format === "International" || saved?.format === "Absolute"
        ? saved.format
        : "Indian",
    percentChange: saved?.percentChange === true,
  };
}

export function validLot(size?: number): size is number {
  return Number.isSafeInteger(size) && Number(size) > 0;
}

export function countUnit(
  item: Pick<Instrument, "segment" | "lotSize">,
  preferred: CountUnit,
): CountUnit {
  if (item.segment === "MCXFO" || item.segment === "NSECO") return "Lots";
  return (item.segment === "NSEFO" || item.segment === "BSEFO") &&
    validLot(item.lotSize)
    ? preferred
    : "Qty";
}

// XTS reports NSE and BSE F&O in units. Commodity counts are already in trading lots.
// Never round a mismatched contract into an apparently valid number of lots.
export function countIn(
  value: number | undefined,
  unit: CountUnit,
  lotSize?: number,
  inLots = false,
) {
  if (value == null || !Number.isSafeInteger(value)) return undefined;
  if (inLots) return unit === "Lots" ? value : undefined;
  if (unit === "Qty") return value;
  if (!validLot(lotSize) || value % lotSize !== 0) return undefined;
  return value / lotSize;
}

export function changePercent(leg: Leg) {
  if (leg.change == null || leg.oi == null) return undefined;
  const before = leg.oi - leg.change;
  return before > 0 ? (leg.change / before) * 100 : undefined;
}

export function formatCount(
  value: number | undefined,
  style: NumberStyle,
  full = false,
) {
  if (value == null || !Number.isFinite(value)) return "—";
  const international = style === "International";
  const n = Math.abs(value);
  if (!full && style !== "Absolute" && n >= 1000) {
    const scales: [number, string][] = international
      ? [
          [1e9, "B"],
          [1e6, "M"],
          [1e3, "K"],
        ]
      : [
          [1e7, "Cr"],
          [1e5, "L"],
          [1e3, "K"],
        ];
    const [divisor, suffix] = scales.find(([scale]) => n >= scale)!;
    return Number((value / divisor).toFixed(2)) + " " + suffix;
  }
  return value.toLocaleString(international ? "en-US" : "en-IN", {
    maximumFractionDigits: 2,
  });
}

export function delta(
  value: number | undefined,
  style: NumberStyle,
  percent = false,
  full = false,
) {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  if (percent && value !== 0 && Math.abs(value) < 0.01)
    return value > 0 ? "< +0.01%" : "> −0.01%";
  return (
    sign + (percent ? value.toFixed(2) + "%" : formatCount(value, style, full))
  );
}

export function contractDisplay(item: Instrument, settings: DisplaySettings) {
  const unit = countUnit(item, settings.unit);
  const inLots = item.segment === "MCXFO" || item.segment === "NSECO";
  const format = (n?: number, full = false) =>
    formatCount(countIn(n, unit, item.lotSize, inLots), settings.format, full);
  const average = (n: number) =>
    formatCount(
      unit === "Lots" && !inLots && validLot(item.lotSize)
        ? n / item.lotSize
        : n,
      settings.format,
    );
  return { unit, format, average };
}
