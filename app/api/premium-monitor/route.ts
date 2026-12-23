import { nowIST, type DerivativeSegment } from "../../../lib/market";
import { optionHistory, optionExpiries } from "../../../lib/broker";
import { database, cached } from "../../../lib/cache";
import {
  detectPremiumAlerts,
  monitorConfig,
  webhookUrl,
} from "../../../lib/premium-monitor";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("Monitoring disabled", { status: 503 });
  if (request.headers.get("authorization") !== "Bearer " + secret)
    return new Response("Unauthorized", { status: 401 });
  if (process.env.PREMIUM_MONITOR_ENABLED !== "1")
    return new Response("Monitoring disabled", { status: 503 });
  if (!database) return new Response("Storage unavailable", { status: 503 });
  let pairs;
  let hook: URL | undefined;
  try {
    pairs = monitorConfig(process.env.PREMIUM_MONITOR_PAIRS);
    hook = webhookUrl(process.env.PREMIUM_MONITOR_WEBHOOK);
    if (!pairs.length || !hook)
      return new Response("Monitor configuration incomplete", { status: 503 });
    for (const pair of pairs) {
      const segment = pair.callKey.split("-")[0] as DerivativeSegment;
      const contracts = await optionExpiries(segment, pair.symbol);
      const strike = contracts
        .find((c) => c.date === pair.expiry)
        ?.strikes.find((s) => s.strike === pair.strike);
      if (strike?.CE !== pair.callKey || strike?.PE !== pair.putKey)
        throw Error("Monitor pair no longer listed");
    }
    const keys = [...new Set(pairs.flatMap((p) => [p.callKey, p.putKey]))];
    const history = await optionHistory(keys, request.signal);
    const detected = detectPremiumAlerts(pairs, history, nowIST());
    let delivered = 0;
    for (const alert of detected) {
      await cached(
        "premium-alert-" + alert.dedupeKey,
        30 * 86400,
        async () => {
          const response = await fetch(hook!, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": alert.dedupeKey,
            },
            body: JSON.stringify({
              source: "StockView",
              type: "premium-threshold",
              alerts: [alert],
            }),
            signal: AbortSignal.timeout(8000),
            redirect: "error",
          });
          if (!response.ok) throw Error("Webhook delivery failed");
          delivered++;
          return { time: alert.time };
        },
        true,
      );
    }
    return Response.json(
      { checkedPairs: pairs.length, delivered },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      "Premium monitor failed",
      error instanceof Error ? error.message : "unknown",
    );
    return new Response("Premium monitor failed", { status: 503 });
  }
}
