import type { NextConfig } from "next";
import { BASE_PATH, MY_PROFILE_URL } from "./src/lib/base-path";

const nextConfig: NextConfig = {
  // @ffmpeg-installer/ffmpeg picks its platform binary via a runtime
  // require() built from a variable path — Turbopack can't statically
  // resolve that and fails the build. Keep it external so it's just
  // require()'d by Node at runtime instead of bundled.
  // oracledb (src/infrastructure/database) loads optional native modules and
  // reads tnsnames/wallet files at runtime — bundling it breaks both.
  // pg (the Postgres driver) optionally require()s pg-native; keep it
  // external so the bundler doesn't try to resolve that.
  serverExternalPackages: ["@ffmpeg-installer/ffmpeg", "oracledb", "pg"],

  // Served under uat.gcode.in/events through a reverse proxy, which must
  // forward the path unchanged (no prefix stripping). See src/lib/base-path.ts.
  // The events list is the homepage ("/events") and event pages sit right
  // under it ("/events/<id>"), from app/(public)/(events).
  basePath: BASE_PATH,

  // Events has no profile page of its own: old links go to Advisory's.
  // basePath: false so neither side gets /events added to it.
  async redirects() {
    return [
      {
        source: `${BASE_PATH}/profile`,
        destination: MY_PROFILE_URL,
        basePath: false,
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
