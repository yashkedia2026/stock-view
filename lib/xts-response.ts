// Keep upstream bodies and credentials out of client errors and server logs.
export class XtsError extends Error {
  readonly endpoint: string;
  readonly status: number;
  constructor(endpoint: string, status: number, reason: string) {
    super(reason);
    this.endpoint = endpoint;
    this.status = status;
  }
}

export async function xtsResult(response: Response, endpoint: string) {
  const status = response.status;
  const login = endpoint === "auth/login";
  // An expired session can produce an empty or HTML 401. Returning null
  // tells the broker to renew the session and retry the original request once.
  if (!login && status === 401) return null;
  if (status === 429) throw new XtsError(endpoint, status, "rate-limited");
  if (status >= 500) throw new XtsError(endpoint, status, "upstream-failure");
  const data = await response.json().catch(() => {
    throw new XtsError(endpoint, status, "invalid-response");
  });
  if (!response.ok || data?.type === "error" || data?.result == null) {
    const reason = String(data?.description ?? "");
    if (
      !login &&
      /\b(?:invalid|expired) (?:access )?token\b|\btoken\b.{0,40}\b(?:expired|invalid)\b/i.test(
        reason,
      )
    )
      return null;
    throw new XtsError(endpoint, status, "rejected");
  }
  return data.result;
}
