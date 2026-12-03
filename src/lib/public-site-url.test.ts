import { describe, expect, it } from "vitest";
import { publicSiteUrl } from "./public-site-url";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

describe("publicSiteUrl", () => {
  it("uses PUBLIC_BASE_URL when set", () => {
    expect(
      publicSiteUrl(env({ PUBLIC_BASE_URL: "https://uat.gcode.in/events/" })),
    ).toBe("https://uat.gcode.in/events");
  });

  it("falls back to the deployment's domain, keeping the base path", () => {
    const vercel = {
      VERCEL_BRANCH_URL: "dev.vercel.app",
      VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app",
    };
    expect(publicSiteUrl(env({ ...vercel, VERCEL_ENV: "preview" }))).toBe(
      "https://dev.vercel.app/events",
    );
    expect(publicSiteUrl(env({ ...vercel, VERCEL_ENV: "production" }))).toBe(
      "https://prod.vercel.app/events",
    );
    expect(publicSiteUrl(env({}))).toBe("http://localhost:3000/events");
  });
});
