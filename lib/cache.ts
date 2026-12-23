import { createClient } from "@supabase/supabase-js";

export const database =
  process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith("https://") &&
  process.env.SUPABASE_SECRET_KEY
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SECRET_KEY,
        {
          auth: { persistSession: false, autoRefreshToken: false },
        },
      )
    : null;
const memory = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();

export async function invalidateToken(token: string) {
  if (memory.get("xts-session")?.value === token) memory.delete("xts-session");
  if (database) {
    const { error } = await database
      .from("market_cache")
      .update({ payload: null, expires_at: new Date(0).toISOString() })
      .eq("id", "xts-session")
      .eq("payload", JSON.stringify(token));
    if (error) throw Error("Session expiry failed");
  }
}

// Coordinate serverless instances so a second login cannot invalidate the first one.
async function shared<T>(
  key: string,
  seconds: number,
  load: (expired?: T) => Promise<T>,
): Promise<T> {
  if (!database) return load();
  const owner = crypto.randomUUID();
  const table = database.from("market_cache");
  for (let attempt = 0; attempt < 24; attempt++) {
    const { data, error } = await table
      .select("payload,expires_at")
      .eq("id", key)
      .maybeSingle();
    if (error) throw Error("Cache unavailable");
    if (data && Date.parse(data.expires_at) > Date.now())
      return data.payload as T;
    const lock = await database.rpc("claim_market_cache", {
      cache_key: key,
      owner_id: owner,
    });
    if (lock.error) throw Error("Cache unavailable");
    if (lock.data) {
      try {
        const result = await load(data?.payload ?? undefined);
        const saved = await table
          .update({
            payload: result,
            expires_at: new Date(Date.now() + seconds * 1000).toISOString(),
            lease_until: null,
            lease: null,
          })
          .eq("id", key)
          .eq("lease", owner)
          .select("id")
          .single();
        if (saved.error) throw Error("Cache write failed");
        return result;
      } catch (error) {
        await table
          .update({ lease_until: null, lease: null })
          .eq("id", key)
          .eq("lease", owner);
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw Error("Market data busy");
}
export async function cached<T>(
  key: string,
  seconds: number,
  load: (expired?: T) => Promise<T>,
  distributed = false,
): Promise<T> {
  const entry = memory.get(key);
  if (entry && entry.expires > Date.now()) return entry.value as T;
  if (pending.has(key)) return pending.get(key) as Promise<T>;
  const job =
    distributed && database
      ? shared(key, seconds, load)
      : load(entry?.value as T | undefined);
  pending.set(key, job);
  try {
    const value = await job;
    if (memory.size >= 160) memory.delete(memory.keys().next().value!);
    if (!distributed || !database)
      memory.set(key, { value, expires: Date.now() + seconds * 1000 });
    return value;
  } finally {
    pending.delete(key);
  }
}
