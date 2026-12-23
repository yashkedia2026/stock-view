import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const supabase =
  url?.startsWith("https://") && publishable
    ? createClient(url, publishable)
    : null;

export async function market<T>(
  action: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token;
  const result = await fetch(
    "/api/market?" + new URLSearchParams({ action, ...params }),
    {
      headers: token ? { Authorization: "Bearer " + token } : {},
      signal,
      cache: "no-store",
    },
  );
  if (!result.ok)
    throw Object.assign(Error("Market data unavailable"), {
      status: result.status,
    });
  return result.json();
}
