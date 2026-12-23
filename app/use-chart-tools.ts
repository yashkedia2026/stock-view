import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react";
import { volumeProfile, type Anchor, type Drawing, type DrawingKind } from "../lib/chart-tools";
import type { Bar, Instrument, Interval } from "../lib/market";
import { useIndexVolume } from "./use-index-volume";
import { ChartAnnotations, drawingHandle, type AnchorKey, type PriceChartApi } from "./chart-annotations";

export const drawingKinds: DrawingKind[] = [
  "Trendline", "Horizontal level", "Rectangle", "Note", "Fibonacci",
];
export const noDrawings: readonly Drawing[] = [];
type ProfileMode = "off" | "visible" | "fixed";
type Tool = DrawingKind | "profile";

export function useChartTools({
  engine,
  node,
  interval,
  bars,
  active,
  dark,
  changes,
  drawings = noDrawings,
  indexVolume,
  monitorVolume = false,
}: {
  engine: RefObject<PriceChartApi | null>;
  node: RefObject<HTMLDivElement | null>;
  interval: Interval;
  bars: Bar[];
  active: Instrument;
  dark: boolean;
  changes?: (drawings: Drawing[]) => void;
  drawings?: readonly Drawing[];
  indexVolume?: ReturnType<typeof useIndexVolume>;
  monitorVolume?: boolean;
}) {
  const primitive = useRef<ChartAnnotations>(null);
  const [tool, setTool] = useState<Tool>();
  const [draft, setDraft] = useState<Anchor>();
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<ProfileMode>("off");
  const [fixed, setFixed] = useState<[number, number]>();
  const [visible, setVisible] = useState<[number, number]>();
  const [moving, setMoving] = useState<Drawing>();
  const index = active.kind === "INDEX";
  const fallbackVolume = useIndexVolume(active, interval, bars, [], undefined,
    index && !indexVolume && (mode !== "off" || monitorVolume));
  const sourced = indexVolume ?? fallbackVolume;
  const volumeBars = index ? sourced?.data : bars;
  const bounds = mode === "fixed" ? fixed : visible;
  const profile = useMemo(
    () => mode !== "off" && volumeBars && bounds
      ? volumeProfile(volumeBars, ...bounds, 24, index)
      : undefined,
    [mode, volumeBars, bounds, index],
  );

  function start(next?: Tool) {
    setTool(next);
    setDraft(undefined);
  }

  function chooseMode(next: ProfileMode) {
    setMode(next);
    start(next === "fixed" && !fixed ? "profile" : undefined);
  }

  function select(id: string) {
    setSelected(id);
    setNote(drawings.find((drawing) => drawing.id === id)?.text ?? "");
    start();
  }

  const chosen = drawings.find(({ id }) => id === selected);
  const replace = (drawing: Drawing) => changes?.(
    drawings.map((entry) => entry.id === drawing.id ? drawing : entry),
  );
  const addPoint = useEffectEvent((anchor: Anchor) => {
    if (!tool) return;
    const onePoint = tool === "Horizontal level" || tool === "Note";
    if (!onePoint && !draft) {
      setDraft(anchor);
      return;
    }
    if (tool === "profile" && draft) {
      setFixed([draft.time, anchor.time]);
    } else if (tool !== "profile" && changes) {
      const drawing = {
        id: crypto.randomUUID(), kind: tool, start: draft ?? anchor,
        ...(draft ? { end: anchor } : {}),
        ...(tool === "Note" ? { text: note.trim() } : {}),
      };
      changes([...drawings, drawing]);
      setSelected(drawing.id);
    }
    start();
  });

  const capture = useEffectEvent((api: PriceChartApi, x: number, y: number) => {
    if (tool) return tool === "Note" && !note.trim() ? undefined : { picking: true } as const;
    if (!chosen || !changes) return;
    const key = drawingHandle(api, chosen, x, y);
    if (key) return { picking: false, key, drawing: chosen } as const;
  });
  const acceptChange = useEffectEvent((drawing: Drawing) => replace(drawing));
  const cancel = useEffectEvent(() => {
    if (tool) start();
  });

  useEffect(() => {
    const api = engine.current;
    const element = node.current;
    if (!api || !element) return;
    const layer = new ChartAnnotations(api);
    const pane = api.candles.getPane();
    pane.attachPrimitive(layer);
    primitive.current = layer;
    let drag: { pointer: number; picking: true } |
      { pointer: number; picking: false; key: AnchorKey; drawing: Drawing } |
      undefined;
    function point(event: PointerEvent) {
      const rect = pane.getHTMLElement()?.getBoundingClientRect();
      if (!rect) return;
      const size = api!.chart.paneSize(pane.paneIndex());
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (x < 0 || y < 0 || x >= size.width || y >= size.height) return;
      return { x, y };
    }
    function anchor(event: PointerEvent) {
      const p = point(event);
      if (!p) return;
      const time = api!.chart.timeScale().coordinateToTime(p.x);
      const price = api!.candles.coordinateToPrice(p.y);
      return typeof time === "number" && price !== null ? { time, price } : undefined;
    }
    function prevent(event: PointerEvent) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    function down(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      const p = point(event);
      const action = p && capture(api!, p.x, p.y);
      if (!action) return;
      drag = { ...action, pointer: event.pointerId };
      element!.setPointerCapture(event.pointerId);
      prevent(event);
    }
    function move(event: PointerEvent) {
      if (!drag || drag.pointer !== event.pointerId) return;
      const a = anchor(event);
      if (!drag.picking && a) setMoving({ ...drag.drawing, [drag.key]: a });
      prevent(event);
    }
    function end(event: PointerEvent) {
      if (!drag || drag.pointer !== event.pointerId) return;
      const a = event.type === "pointerup" && anchor(event);
      if (a) {
        if (drag.picking) addPoint(a);
        else acceptChange({ ...drag.drawing, [drag.key]: a });
      }
      drag = undefined;
      setMoving(undefined);
      prevent(event);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") cancel();
    }
    element.addEventListener("pointerdown", down, true);
    element.addEventListener("pointermove", move, true);
    element.addEventListener("pointerup", end, true);
    element.addEventListener("pointercancel", end, true);
    window.addEventListener("keydown", escape);
    return () => {
      if (engine.current === api) pane.detachPrimitive(layer);
      primitive.current = null;
      element.removeEventListener("pointerdown", down, true);
      element.removeEventListener("pointermove", move, true);
      element.removeEventListener("pointerup", end, true);
      element.removeEventListener("pointercancel", end, true);
      window.removeEventListener("keydown", escape);
    };
  }, [engine, node, dark, interval]);

  useEffect(() => {
    const api = engine.current;
    if (!api || mode !== "visible") return;
    let frame = 0;
    const scale = api.chart.timeScale();
    function report() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const range = scale.getVisibleRange();
        if (typeof range?.from === "number" && typeof range.to === "number")
          setVisible((previous) => previous?.[0] === range.from && previous?.[1] === range.to
            ? previous : [Number(range.from), Number(range.to)]);
      });
    }
    scale.subscribeVisibleTimeRangeChange(report);
    report();
    return () => {
      cancelAnimationFrame(frame);
      if (engine.current === api) scale.unsubscribeVisibleTimeRangeChange(report);
    };
  }, [mode, engine, interval, dark]);

  useEffect(() => {
    primitive.current?.update({
      drawings: moving ? drawings.map((d) => d.id === moving.id ? moving : d) : drawings,
      selected, draft, dark, profile, first: bars[0]?.time, last: bars.at(-1)?.time,
    });
  }, [drawings, moving, selected, draft, dark, profile, bars, interval]);

  return {
    tool, draft, start, profile, mode, chooseMode, chosen, select, note, setNote, drawings, volumeBars,
    profileSource: index ? (sourced ? "Constituent shares mapped to index prices" : "Index volume unavailable") : "Traded quantity",
    indexStatus: sourced?.status,
    saveNote: () => {
      if (chosen?.kind === "Note" && note.trim()) replace({ ...chosen, text: note.trim() });
    },
    remove: () => {
      changes?.(drawings.filter((drawing) => drawing.id !== selected));
      select("");
    },
  };
}
