import type { NextConfig } from "next";
import { BASE_PATH } from "./src/lib/asset";

const nextConfig: NextConfig = {
  // Served at gcode.in/events (routed here by the landing site) and on its
  // own at events.gcode.in/events. URLs Next doesn't prefix itself use
  // asset() from src/lib/asset.ts.
  basePath: BASE_PATH,
  // @ffmpeg-installer/ffmpeg picks its platform binary via a runtime
  // require() built from a variable path — Turbopack can't statically
  // resolve that and fails the build. Keep it external so it's just
  // require()'d by Node at runtime instead of bundled.
  // oracledb (src/infrastructure/database) loads optional native modules and
  // reads tnsnames/wallet files at runtime — bundling it breaks both.
  serverExternalPackages: ["@ffmpeg-installer/ffmpeg", "oracledb"],
};

export default nextConfig;
