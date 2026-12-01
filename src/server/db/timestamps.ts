import "server-only";

// ISO 8601 with an offset → a string for TO_TIMESTAMP_TZ(:x, TZ_STAMP),
// keeping the offset as the packages' JSON_TABLE TIMESTAMP WITH TIME ZONE
// columns did ("…T10:00:00+05:30" stays +05:30; "Z" becomes +00:00).
// Fractions of a second are dropped. Throws on anything else.

export const TZ_STAMP = `'YYYY-MM-DD"T"HH24:MI:SSTZH:TZM'`;

const ISO_WITH_OFFSET =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function toTzStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = ISO_WITH_OFFSET.exec(iso);
  if (!m) throw new RangeError(`Not an ISO timestamp with an offset: ${iso}`);
  return `${m[1]}:${m[2] ?? "00"}${m[3] === "Z" ? "+00:00" : m[3]}`;
}
