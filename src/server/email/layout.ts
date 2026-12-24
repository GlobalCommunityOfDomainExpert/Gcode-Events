import "server-only";
import { BASE_PATH } from "@/lib/base-path";

// The shared GCODE mail layout (header, accent bar, signature, footer) lives
// in the shared email package; this path stays so existing imports keep
// working. Values interpolated into HTML must go through escapeHtml;
// `heading` and `content` are trusted markup.
export { BRAND, button, escapeHtml, paragraph, wrapLayout } from "@globalcommunityofdomainexpert/email";

// Links in mail point at the public site, base path included
// (https://events.gcode.in/events). PUBLIC_BASE_URL overrides it, also with
// the base path (e.g. https://uat.gcode.in/events). `path` is an in-app path.
export function siteUrl(path: string): string {
  const base = (
    process.env.PUBLIC_BASE_URL ?? `https://events.gcode.in${BASE_PATH}`
  ).replace(/\/$/, "");
  return `${base}${path}`;
}
