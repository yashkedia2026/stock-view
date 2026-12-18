import { configured, instruments, quotes } from "../../../lib/broker";
import { cached } from "../../../lib/cache";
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
  if (!configured) return reply({ error: "Broker unavailable" }, 503);
  try {
    const directory = excelDirectory(await instruments("NSECM"), scope);
    const cursor = query.get("cursor")!;
    const page = excelPage(directory, cursor === "start" ? "" : cursor);
    if (!page)
      return reply({ error: "Directory changed. Refresh again." }, 409);
    const rows = await cached(
      page.cacheKey,
      60,
      () =>
        excelRows(
          page.securities,
          quotes,
          () => new Promise((resolve) => setTimeout(resolve, 1100)),
        ),
      true,
    );
    return reply({ rows, next: page.next });
  } catch {
    return reply(
      {
        error:
          "Excel price refresh failed. Check the broker and feed settings.",
      },
      503,
    );
  }
}
