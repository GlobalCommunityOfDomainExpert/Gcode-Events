// The organizer's free-text Duration ("3 hours", "1h 30m", "90 min") as
// milliseconds. The editor asks for no end time, so the event's end is the
// start plus this. Null when the text has no number with a unit.
const UNIT_MS = { d: 86_400_000, h: 3_600_000, m: 60_000 } as const;

export function parseDurationMs(text: string): number | null {
  const parts = text
    .toLowerCase()
    .matchAll(/(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m)(?![a-z])/g);
  let total = 0;
  for (const [, n, unit] of parts)
    total += Number(n) * UNIT_MS[unit[0] as keyof typeof UNIT_MS];
  return total > 0 ? total : null;
}

/** ISO end time, or undefined when there is no start or no readable duration. */
export function endFromDuration(
  startIso: string | null | undefined,
  duration: string,
): string | undefined {
  const ms = parseDurationMs(duration);
  if (!startIso || ms === null) return undefined;
  return new Date(Date.parse(startIso) + ms).toISOString();
}
