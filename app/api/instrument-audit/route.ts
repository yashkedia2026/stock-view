import { auditCoverage } from "../../../lib/broker";
import { database } from "../../../lib/cache";
import { coverageChanges } from "../../../lib/coverage";
import { marketFailure } from "../../../lib/xts-response";

export const runtime = "nodejs";
export const maxDuration = 180;
const id = "instrument-coverage-v1";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("Audit disabled", { status: 503 });
  if (request.headers.get("authorization") !== "Bearer " + secret)
    return new Response("Unauthorized", { status: 401 });
  if (!database) return new Response("Storage unavailable", { status: 503 });
  try {
    const { data, error } = await database
      .from("market_cache")
      .select("payload")
      .eq("id", id)
      .maybeSingle();
    if (error) throw Error("Cannot read previous audit");
    const groups = await auditCoverage();
    const warnings = coverageChanges(groups, data?.payload?.groups);
    const payload = { checkedAt: new Date().toISOString(), groups, warnings };
    const saved = await database
      .from("market_cache")
      .upsert({
        id,
        payload,
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
      });
    if (saved.error) throw Error("Cannot save audit");
    if (warnings.length) console.warn("Review instrument coverage", warnings);
    else
      console.info(
        "Instrument coverage checked",
        Object.keys(groups).length,
        "groups",
      );
    return Response.json(payload, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Instrument audit failed", marketFailure(error));
    return new Response("Instrument audit failed", { status: 503 });
  }
}
