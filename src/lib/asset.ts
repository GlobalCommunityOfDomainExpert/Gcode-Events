// The events app can be served inside another site (gcode.in/events is routed
// to this app by that site, a Next.js "multi-zone"). Root-relative URLs such
// as /api/v1/... or /app-logo.png would then be asked of the other site, which
// does not have them. NEXT_PUBLIC_ASSET_PREFIX (for example "/events-static")
// moves every one of them under a prefix that the other site forwards to this
// app. Unset, as in local development and on events.gcode.in, nothing changes.
// See next.config.ts for the matching rewrites.
const PREFIX = process.env.NEXT_PUBLIC_ASSET_PREFIX ?? "";

/** A file in /public, or an /api route, as the browser must ask for it. */
export const asset = (path: string): string => `${PREFIX}${path}`;
