import { ApiError } from "./client";

// The server said there is no such thing (or the id in the URL is nonsense).
// Anything else — timeouts, 500s, a dropped connection — means we don't know,
// and must not be reported as "not found".
export const isMissing = (err: unknown) =>
  err instanceof ApiError && (err.status === 404 || err.status === 400);
