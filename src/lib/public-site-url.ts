import { BASE_PATH } from "./base-path";

/**
 * Absolute address of this deployment's app, for tags crawlers read (they need
 * a full URL). PUBLIC_BASE_URL wins; else Vercel's own domain for this
 * deployment, which serves the app under the base path too. Server only.
 */
export function publicSiteUrl(env = process.env): string {
  if (env.PUBLIC_BASE_URL) return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : (env.VERCEL_BRANCH_URL ?? env.VERCEL_URL);
  return `${host ? `https://${host}` : "http://localhost:3000"}${BASE_PATH}`;
}
