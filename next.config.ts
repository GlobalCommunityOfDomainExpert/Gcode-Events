import type { NextConfig } from "next";

// Served inside another site (gcode.in/events is routed here by that site)?
// Then set NEXT_PUBLIC_ASSET_PREFIX=/events-static: Next's own files, the
// images in /public, /api and the image optimizer are all asked for under that
// prefix, which the other site forwards to this app. Unset (local development,
// events.gcode.in on its own) nothing is prefixed. See src/lib/asset.ts.
const prefix = process.env.NEXT_PUBLIC_ASSET_PREFIX ?? "";

const nextConfig: NextConfig = {
  assetPrefix: prefix || undefined,
  images: prefix ? { path: `${prefix}/_next/image` } : undefined,
  async rewrites() {
    if (!prefix) return [];
    return {
      beforeFiles: [
        { source: `${prefix}/_next/image`, destination: "/_next/image" },
        { source: `${prefix}/api/:path*`, destination: "/api/:path*" },
        // A file in /public (or the app icon): one segment with an extension.
        {
          source: `${prefix}/:file([^/]+[.][A-Za-z0-9]+)`,
          destination: "/:file",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  // @ffmpeg-installer/ffmpeg picks its platform binary via a runtime
  // require() built from a variable path — Turbopack can't statically
  // resolve that and fails the build. Keep it external so it's just
  // require()'d by Node at runtime instead of bundled.
  // oracledb (src/infrastructure/database) loads optional native modules and
  // reads tnsnames/wallet files at runtime — bundling it breaks both.
  serverExternalPackages: ["@ffmpeg-installer/ffmpeg", "oracledb"],
};

export default nextConfig;
