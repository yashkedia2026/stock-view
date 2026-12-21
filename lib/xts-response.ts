// Keep upstream bodies and credentials out of client errors and server logs.
export function xtsCredential(value?: string) {
  const input = value?.trim() ?? "";
  // A copied .env assignment can retain its literal quotes in a hosting UI.
  // Keep embedded # characters and punctuation intact.
  return input.replace(/^(['"])(.*)\1$/, "$2").trim();
}

export class XtsError extends Error {
  readonly endpoint: string;
  readonly status: number;
  constructor(endpoint: string, status: number, reason: string) {
    super(reason);
    this.endpoint = endpoint;
    this.status = status;
  }
}

export function marketFailure(error: unknown) {
  if (error instanceof XtsError)
    return {
      endpoint: error.endpoint,
      upstreamStatus: error.status,
      reason: error.message,
    };
  const known = [
    "Cache unavailable",
    "Cache write failed",
    "Market data busy",
    "Session expired",
    "Session expiry failed",
    "Eureka login failed",
    "No prices",
    "Check Excel feed scope",
  ];
  return {
    reason:
      error instanceof Error && known.includes(error.message)
        ? error.message
        : "unexpected",
  };
}

function loginFailure(description: string) {
  // Use fixed categories only. A broker response may echo submitted values.
  if (/rate limit|too many|maximum.*login/i.test(description))
    return "rate-limited";
  if (/\bip\b|whitelist|allowlist/i.test(description))
    return "login-network-policy";
  if (/app[ _-]?key|secret|credentials?/i.test(description))
    return "login-credentials";
  if (/already logged|active session|multiple session/i.test(description))
    return "login-session-conflict";
  if (/disabled|blocked|deactivated/i.test(description))
    return "login-disabled";
  return "rejected";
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
    throw new XtsError(
      endpoint,
      status,
      login ? loginFailure(reason) : "rejected",
    );
  }
  return data.result;
}
