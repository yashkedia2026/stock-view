import { createHash, timingSafeEqual } from "node:crypto";
import type { Instrument, Quote } from "./market";

type Security = { key: string; isin: string };
type ExcelRow = { isin: string; price: number; asOf: string };
const pageSize = 50;

export function excelAuthorized(header: string | null, password: string) {
  const expected =
    "Basic " + Buffer.from("stockview:" + password).toString("base64");
  const actual = Buffer.from(header ?? "");
  return (
    password.length >= 32 &&
    actual.length === expected.length &&
    timingSafeEqual(actual, Buffer.from(expected))
  );
}

// Only the server selects the universe. Never use a workbook value as a URL parameter.
export function excelDirectory(items: Instrument[], scope: string) {
  const allowed = new Set(
    scope
      .toUpperCase()
      .split(",")
      .map((s) => s.trim()),
  );
  const securities: Security[] = [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { key, isin, kind, segment, symbol } of items) {
    if (
      segment !== "NSECM" ||
      kind !== "EQ" ||
      !isin ||
      !/^IN[A-Z0-9]{9}[0-9]$/.test(isin) ||
      !/^NSECM-\d+$/.test(key)
    )
      continue;
    if (seen.has(key) || seen.has(isin)) {
      if (seen.has(key)) duplicates.add(key);
      if (seen.has(isin)) duplicates.add(isin);
    }
    seen.add(key);
    seen.add(isin);
    if (scope === "ALL_EQ" || allowed.has(symbol))
      securities.push({ key, isin });
  }
  const unique = securities
    .filter((s) => !duplicates.has(s.key) && !duplicates.has(s.isin))
    .sort((a, b) => a.isin.localeCompare(b.isin));
  if (!unique.length || unique.length > 5000)
    throw Error("Check Excel feed scope");
  const version = createHash("sha256")
    .update(JSON.stringify(unique))
    .digest("hex")
    .slice(0, 20);
  return { unique, version };
}

export function excelPage(
  directory: ReturnType<typeof excelDirectory>,
  cursor: string,
) {
  const { unique, version } = directory;
  const [revision, raw] = cursor.split(".");
  const offset = cursor ? Number(raw) : 0;
  if (
    cursor &&
    (revision !== version ||
      cursor !== version + "." + offset ||
      !Number.isInteger(offset) ||
      offset < pageSize ||
      offset % pageSize ||
      offset >= unique.length)
  )
    return null;
  const end = offset + pageSize;
  return {
    securities: unique.slice(offset, end),
    next: end < unique.length ? version + "." + end : null,
    cacheKey: "excel-" + version + "-" + offset,
  };
}

export async function excelRows(
  securities: Security[],
  load: (keys: string[]) => Promise<Record<string, Quote>>,
  pause: () => Promise<void>,
) {
  const rows: ExcelRow[] = [];
  for (let start = 0; start < securities.length; start += 10) {
    const batch = securities.slice(start, start + 10);
    const quotes = await load(batch.map((item) => item.key));
    for (const { key, isin } of batch) {
      const quote = quotes[key];
      if (
        !quote ||
        !Number.isFinite(quote.price) ||
        quote.price <= 0 ||
        !Number.isSafeInteger(quote.updated) ||
        quote.updated < 946684800 ||
        quote.updated > 4102444800
      )
        continue;
      // StockView stores XTS times as IST wall-clock seconds, like the chart.
      const asOf = new Date(quote.updated * 1000).toISOString().slice(0, 19);
      rows.push({ isin, price: quote.price, asOf });
    }
    // Include the page boundary. Excel follows the cursor sequentially.
    await pause();
  }
  return rows;
}
