import { configured, excelQuotes, instruments } from "../../../lib/broker";
import { cached } from "../../../lib/cache";
import { marketFailure } from "../../../lib/xts-response";
import {
  excelAuthorized,
  excelDirectory,
  excelPage,
  excelRows,
} from "../../../lib/excel";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const password = process.env.STOCK_VIEW_EXCEL_PASSWORD ?? "";
  const scope = process.env.STOCK_VIEW_EXCEL_SYMBOLS?.trim() ?? "";
  const reply = (body: unknown, status = 200) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        ...(status === 401
          ? { "WWW-Authenticate": 'Basic realm="StockView Excel"' }
          : {}),
      },
    });
  if (!scope || password.length < 32)
    return reply({ error: "Feed disabled" }, 404);
  if (!excelAuthorized(request.headers.get("authorization"), password))
    return reply({ error: "Excel credentials required" }, 401);
  const query = new URL(request.url).searchParams;
  if (query.size === 0) return reply({ feed: "NSECM", enabled: configured });
  if (query.size !== 1 || !query.get("cursor"))
    return reply({ error: "Invalid request" }, 400);
  if (!configured) {
    console.error("Excel feed unavailable", { stage: "broker-config" });
    return reply({ error: "Broker unavailable" }, 503);
  }
  let stage = "master";
  let offset: number | undefined;
  try {
    const items = await instruments("NSECM");
    stage = "directory";
    const directory = excelDirectory(items, scope);
    const cursor = query.get("cursor")!;
    const page = excelPage(directory, cursor === "start" ? "" : cursor);
    if (!page)
      return reply({ error: "Directory changed. Refresh again." }, 409);
    offset = cursor === "start" ? 0 : Number(cursor.split(".")[1]);
    stage = "page-cache";
    const rows = await cached(
      page.cacheKey,
      5,
      async () => {
        stage = "quotes";
        const data = await excelRows(page.securities, excelQuotes);
        stage = "cache-write";
        return data;
      },
      true,
    );
    return reply({ rows, next: page.next });
  } catch (error) {
    console.error("Excel feed unavailable", {
      stage,
      offset,
      ...marketFailure(error),
    });
    return reply(
      {
        error:
          "Excel price refresh failed. Check the broker and feed settings.",
      },
      503,
    );
  }
}
