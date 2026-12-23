import { useEffect, useState } from "react";
import { market } from "../lib/account";
import { nowIST, tradingHours, type Segment } from "../lib/market";

type TableAction = "quotes" | "oi";

export function useStrikeTable<T>(
  action: TableAction,
  ids: string,
  visible: boolean,
  live: boolean,
  segment: Segment,
  interval: number,
) {
  const [snapshot, setSnapshot] = useState<{
    ids: string;
    data?: T;
    failed?: boolean;
  }>();

  useEffect(() => {
    if (!ids || !visible || !live) return;
    let active = true;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let delay = interval;
    let retryAt = 0;

    async function poll() {
      if (!active || document.hidden || request) return;
      if (retryAt > Date.now()) {
        timer = setTimeout(poll, retryAt - Date.now());
        return;
      }
      if (!tradingHours(segment, nowIST())) {
        timer = setTimeout(poll, interval);
        return;
      }
      const controller = new AbortController();
      const started = Date.now();
      request = controller;
      try {
        const data = await market<T>(
          action,
          { ids },
          AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        );
        if (!active || controller.signal.aborted || document.hidden) return;
        setSnapshot({ ids, data });
        delay = interval;
        retryAt = 0;
      } catch (error) {
        if (!active || controller.signal.aborted || document.hidden) return;
        setSnapshot((current) => ({
          ids,
          data: current?.ids === ids ? current.data : undefined,
          failed: true,
        }));
        delay = Math.min(delay * 2, 60_000);
        if ((error as { status?: number }).status === 429)
          delay = Math.max(delay, 30_000);
        retryAt = Date.now() + delay;
      } finally {
        if (request === controller) {
          request = undefined;
          if (active && !document.hidden) {
            const wait = Math.max(
              250,
              Math.max(retryAt, started + delay) - Date.now(),
            );
            timer = setTimeout(poll, wait);
          }
        }
      }
    }

    function onVisibility() {
      clearTimeout(timer);
      if (document.hidden) {
        request?.abort();
        request = undefined;
      } else {
        void poll();
      }
    }

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [action, ids, visible, live, segment, interval]);

  return snapshot?.ids === ids ? snapshot : undefined;
}
