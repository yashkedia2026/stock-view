type PremiumMinute = readonly [minute: number, premium: number];

export type DecaySession = {
  instrument: string;
  date: string;
  expiry: string;
  call: number;
  put: number;
  minutes: PremiumMinute[];
};

const dayMs = 86_400_000;
const daySeconds = dayMs / 1000;
const maxSessions = 36;

export function sessionDate(time: number) {
  return new Date(time * 1000).toISOString().slice(0, 10);
}

export function daysToExpiry(date: string, expiry: string) {
  return (Date.parse(expiry) - Date.parse(date)) / dayMs;
}

export function sessionAtDTE(expiry: string, dte: number) {
  return new Date(Date.parse(expiry) - dte * dayMs).toISOString().slice(0, 10);
}

export function previousSession(
  candles: readonly { time: number }[],
  date: string,
) {
  return candles.reduce<string | undefined>((latest, { time }) => {
    const session = sessionDate(time);
    return session < date && (!latest || session > latest) ? session : latest;
  }, undefined);
}

export function decaySession(
  selection: Omit<DecaySession, "minutes">,
  rows: readonly { time: number; premium: number; call: number; put: number }[],
): DecaySession {
  const start = Date.parse(selection.date) / 1000;
  const minutes = new Map<number, number>();
  for (const row of rows) {
    const seconds = row.time - start;
    if (
      seconds >= 0 &&
      seconds < daySeconds &&
      seconds % 60 === 0 &&
      row.call === selection.call &&
      row.put === selection.put &&
      Number.isFinite(row.premium) &&
      row.premium > 0
    ) {
      minutes.set(seconds / 60, row.premium);
    }
  }
  return { ...selection, minutes: [...minutes].sort(([a], [b]) => a - b) };
}

export function sessionKey(session: Omit<DecaySession, "minutes">) {
  const { instrument, date, expiry, call, put } = session;
  return JSON.stringify([instrument, date, expiry, call, put]);
}

export function rememberSession(
  archive: DecaySession[],
  session: DecaySession,
) {
  if (!session.minutes.length) return archive;
  const key = sessionKey(session);
  const existing = archive.find((item) => sessionKey(item) === key);
  const minutes = new Map(existing?.minutes);
  for (const [minute, price] of session.minutes) minutes.set(minute, price);
  return [
    { ...session, minutes: [...minutes].sort(([a], [b]) => a - b) },
    ...archive.filter((item) => sessionKey(item) !== key),
  ].slice(0, maxSessions);
}

export function earlierExpiries(
  reference: DecaySession,
  archive: DecaySession[],
  listed: readonly string[],
) {
  const dates = [
    ...listed,
    ...archive
      .filter(
        (item) =>
          item.instrument === reference.instrument &&
          item.date < reference.date,
      )
      .map((item) => item.expiry),
  ];
  return [...new Set(dates)]
    .filter((expiry) => expiry < reference.expiry)
    .sort((a, b) => b.localeCompare(a));
}

export function comparableSessions(
  reference: DecaySession,
  archive: DecaySession[],
) {
  return archive.filter(
    (item) =>
      item.instrument === reference.instrument &&
      item.call === reference.call &&
      item.put === reference.put &&
      item.date < reference.date &&
      item.expiry <= reference.expiry &&
      item.date <= item.expiry &&
      item.minutes.length > 0,
  );
}

export function alignDecay(sessions: readonly DecaySession[]) {
  const [reference, ...comparisons] = sessions;
  if (!reference?.minutes.length || comparisons.some((s) => !s.minutes.length))
    return;
  const maps = sessions.map((session) => new Map(session.minutes));
  const common = reference.minutes
    .map(([minute]) => minute)
    .filter((minute) => maps.every((item) => item.has(minute)));
  const first = common[0];
  const last = common.at(-1);
  if (first === undefined || last === undefined) return;
  const points = Array.from(
    { length: last - first + 1 },
    (_, i) => first + i,
  ).map((minute) => {
    if (!maps.every((item) => item.has(minute))) return { minute };
    const changes = maps.map((item) => item.get(first)! - item.get(minute)!);
    const earlier = changes.slice(1);
    return {
      minute,
      changes,
      average: earlier.length
        ? earlier.reduce((sum, value) => sum + value, 0) / earlier.length
        : undefined,
    };
  });
  return {
    first,
    last,
    matched: common.length,
    missing: points.length - common.length,
    points,
  };
}
