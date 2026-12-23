import type {
  IChartApi,
  IPanePrimitive,
  IPanePrimitivePaneView,
  ISeriesApi,
  Time,
  UTCTimestamp,
  Logical,
} from "lightweight-charts";
import type { Anchor, Drawing, volumeProfile } from "../lib/chart-tools";

export type PriceChartApi = { chart: IChartApi; candles: ISeriesApi<"Candlestick"> };
export type Profile = ReturnType<typeof volumeProfile>;
export type AnchorKey = "start" | "end";
export type DrawingModel = {
  drawings: readonly Drawing[];
  selected: string;
  draft?: Anchor;
  profile: Profile;
  dark: boolean;
  first?: number;
  last?: number;
};

function plottingPoint(api: PriceChartApi, anchor: Anchor) {
  const scale = api.chart.timeScale();
  const time = anchor.time as UTCTimestamp;
  const index = scale.timeToIndex(time, true);
  const x = index === null ? null : scale.logicalToCoordinate(index as number as Logical);
  const y = api.candles.priceToCoordinate(anchor.price);
  return x === null || y === null ? undefined : { x, y };
}

export function drawingHandle(api: PriceChartApi, drawing: Drawing, x: number, y: number) {
  for (const key of ["start", "end"] as const) {
    const anchor = drawing[key];
    const p = anchor && plottingPoint(api, anchor);
    if (p && Math.hypot(p.x - x, p.y - y) <= 13) return key;
  }
}

export class ChartAnnotations implements IPanePrimitive<Time> {
  private requestUpdate?: () => void;
  private model: DrawingModel = { drawings: [], selected: "", profile: undefined, dark: false };
  private readonly views: IPanePrimitivePaneView[];

  constructor(private readonly api: PriceChartApi) {
    this.views = [
      {
        zOrder: () => "bottom",
        renderer: () => ({
          draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) =>
            this.drawProfile(context, mediaSize.width)),
        }),
      },
      {
        zOrder: () => "top",
        renderer: () => ({
          draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) =>
            this.drawAnnotations(context, mediaSize.width)),
        }),
      },
    ];
  }

  attached({ requestUpdate }: { requestUpdate: () => void }) {
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.requestUpdate = undefined;
  }

  paneViews() {
    return this.views;
  }

  update(model: DrawingModel) {
    this.model = model;
    this.requestUpdate?.();
  }

  private drawProfile(context: CanvasRenderingContext2D, width: number) {
    const { profile, dark } = this.model;
    if (!profile) return;
    const maximum = profile.bins[profile.pointOfControl].volume;
    const maxWidth = Math.min(width * 0.25, 160);
    for (const [index, bin] of profile.bins.entries()) {
      if (!bin.volume) continue;
      const top = this.api.candles.priceToCoordinate(bin.high);
      const bottom = this.api.candles.priceToCoordinate(bin.low);
      if (top === null || bottom === null) continue;
      const size = maxWidth * (bin.volume / maximum);
      context.fillStyle =
        index === profile.pointOfControl ? "#e9a45099" :
        index >= profile.bottom && index <= profile.top ?
          (dark ? "#92a4ff65" : "#405ce055") :
          (dark ? "#92a4ff32" : "#405ce028");
      context.fillRect(width - size, top, size, Math.max(1, bottom - top - 1));
    }
  }

  private drawAnnotations(context: CanvasRenderingContext2D, width: number) {
    const { drawings, selected, draft, dark, first, last } = this.model;
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
    };
    const marker = (x: number, y: number) => {
      context.beginPath();
      context.arc(x, y, 5, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    };
    context.strokeStyle = dark ? "#92a4ff" : "#405ce0";
    context.fillStyle = context.strokeStyle;
    context.font = "12px Inter Variable, sans-serif";
    context.lineWidth = 1.5;
    const inHistory = (time: number) => time >= Number(first) && time <= Number(last);
    for (const drawing of drawings) {
      // Anchor-only notes must disappear when their date is outside loaded history.
      if (drawing.kind === "Note" && !inHistory(drawing.start.time)) continue;
      if (drawing.end &&
        Math.max(drawing.start.time, drawing.end.time) < Number(first)) continue;
      if (drawing.end &&
        Math.min(drawing.start.time, drawing.end.time) > Number(last)) continue;
      const start = plottingPoint(this.api, drawing.start);
      const end = drawing.end && plottingPoint(this.api, drawing.end);
      if (!start) continue;
      if (drawing.kind === "Horizontal level") line(0, start.y, width, start.y);
      if (drawing.kind === "Note") {
        marker(start.x, start.y);
        context.fillText(drawing.text ?? "", start.x + 9, start.y - 8, Math.max(40, width - start.x - 10));
      }
      if (end && drawing.end) {
        if (drawing.kind === "Trendline") line(start.x, start.y, end.x, end.y);
        if (drawing.kind === "Rectangle") {
          context.save();
          context.globalAlpha = 0.18;
          context.fillRect(start.x, start.y, end.x - start.x, end.y - start.y);
          context.restore();
          context.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
        }
        if (drawing.kind === "Fibonacci") {
          const left = Math.min(start.x, end.x);
          const right = Math.max(start.x, end.x);
          for (const ratio of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
            const y = this.api.candles.priceToCoordinate(
              drawing.end.price + (drawing.start.price - drawing.end.price) * ratio,
            );
            if (y === null) continue;
            line(left, y, right, y);
            context.fillText(`${ratio * 100}%`, right + 5, y - 3);
          }
        }
      }
      if (drawing.id === selected) {
        marker(start.x, start.y);
        if (end) marker(end.x, end.y);
      }
    }
    const pending = draft && plottingPoint(this.api, draft);
    if (pending) marker(pending.x, pending.y);
  }
}
