// The app is served under /events (gcode.in/events is routed here by the
// landing site, a Next.js "multi-zone"), so next.config.ts sets basePath to
// BASE_PATH. Next adds it to <Link>, the router and its own /_next files, but
// not to plain URLs: fetch(), <img>, next/image src (see the basePath docs),
// EventSource or metadata. Those go through asset().
export const BASE_PATH = "/events";

/** A file in /public, or an /api route, as the browser must ask for it. */
export const asset = (path: string): string => `${BASE_PATH}${path}`;
