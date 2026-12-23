// Keep upstream bodies and credentials out of client errors and server logs.
export function xtsCredential(value?: string) {
  const input = value?.trim() ?? "";
  // A copied .env assignment can retain its literal quotes in a hosting UI.
  // Keep embedded # characters and punctuation intact.
  return input.replace(/^(['"])(.*)\1$/, "$2").trim();
}

export class XtsError extends Error {
  readonly brokerCode?: string;
  readonly endpoint: string;
  readonly status: number;
  constructor(
    endpoint: string,
    status: number,
    reason: string,
    code?: unknown,
  ) {
    super(reason);
    if (typeof code === "string" && /^[a-z]{1,8}-\d{1,6}$/i.test(code))
      this.brokerCode = code;
    this.endpoint = endpoint;
    this.status = status;
  }
}

export function marketFailure(error: unknown) {
  if (error instanceof XtsError)
    return {
      endpoint: error.endpoint,
      upstreamStatus: error.status,
      ...(error.brokerCode && { brokerCode: error.brokerCode }),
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

function dataFailure(reason: string) {
  if (/rate limit|too many requests/i.test(reason)) return "rate-limited";
  if (/permission|entitlement|subscription|access denied/i.test(reason))
    return "market-access";
  if (/instrument|exchange segment/i.test(reason)) return "instrument";
  if (/compression|interval|start time|end time|date range/i.test(reason))
    return "history-parameters";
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
    const reason = [data?.description, data?.message, data?.error?.message]
      .filter((v) => typeof v === "string")
      .join(" ");
    const tokenError =
      /\b(?:invalid|expired) (?:access )?token\b|\btoken\b.{0,40}\b(?:expired|invalid)\b/i.test(
        reason,
      );
    const sessionError =
      /\b(?:invalid|expired) session\b|\bsession (?:has |is )?(?:expired|invalid|terminated)\b|\buser (?:is )?not logged in\b/i.test(
        reason,
      );
    const revoked =
      /\b(?:session|(?:access )?token) (?:has been |is )?(?:revoked|terminated|no longer valid|not valid)\b/i.test(
        reason,
      );
    // Eureka can return HTTP 400 for a missing server-side session even
    // when the request supplied Authorization and indexlist still succeeds.
    const missingSession =
      status === 400 &&
      data?.code === "e-session-0006" &&
      /^token\s*\/\s*authorization not found$/i.test(reason.trim());
    if (!login && (missingSession || tokenError || sessionError || revoked))
      return null;
    throw new XtsError(
      endpoint,
      status,
      login ? loginFailure(reason) : dataFailure(reason),
      data?.code,
    );
  }
  return data.result;
}

// A generic rejection can also mean bad request parameters. Only an explicit
// authentication failure on an independent data request permits renewal.
export async function checkRejection(
  error: unknown,
  probe: () => Promise<boolean>,
): Promise<null> {
  if (
    error instanceof XtsError &&
    error.status === 400 &&
    error.message === "rejected" &&
    error.endpoint !== "instruments/indexlist" &&
    !(await probe())
  )
    return null;
  throw error;
}

export async function reuseOrLogin(
  previous: string | undefined,
  validate: (token: string) => Promise<boolean>,
  login: () => Promise<string>,
) {
  if (previous && (await validate(previous))) return previous;
  return login();
}
