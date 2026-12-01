"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { BASE_PATH } from "@/lib/base-path";

/**
 * gcode.in owns sign-in, sign-up and the password pages for every GCODE app; Events keeps these routes only so old
 * links (/events/sign-in?redirect=…, reset emails) still work, and forwards them there.
 *
 * Empty by default: Events is served on the same domain as gcode.in (uat.gcode.in/events), so "/sign-in" is already
 * the shared page. Set NEXT_PUBLIC_SHARED_AUTH_URL only when running Events on its own, e.g. locally next to the
 * landing site on another port.
 */
const SHARED_AUTH = process.env.NEXT_PUBLIC_SHARED_AUTH_URL ?? "";

export type SharedAuthPage = "sign-in" | "sign-up" | "forgot-password" | "reset-password";

/** The shared page's URL. ?redirect= is an Events path here, and a gcode.in path there, so it gets the base path. */
export function sharedAuthHref(page: SharedAuthPage, params: URLSearchParams): string {
  const query = new URLSearchParams();
  if (page === "reset-password") {
    const token = params.get("token");
    if (token) query.set("token", token);
  } else if (page !== "forgot-password") {
    const back = params.get("redirect");
    // Only a same-app relative path, never "//host" or an absolute URL (open redirect).
    const path = back && back.startsWith("/") && !back.startsWith("//") ? back : "/";
    query.set("redirect", path === "/" ? BASE_PATH : `${BASE_PATH}${path}`);
  }
  const qs = query.size ? `?${query}` : "";
  return `${SHARED_AUTH}/${page}${qs}`;
}

export function ToSharedAuth({ page }: { page: SharedAuthPage }) {
  const params = useSearchParams();
  const href = sharedAuthHref(page, new URLSearchParams(params.toString()));

  useEffect(() => {
    window.location.replace(href);
  }, [href]);

  return (
    <p className="text-text-secondary grid min-h-svh place-items-center p-6 text-center text-sm">
      <span>
        Taking you to GCODE sign-in… <a href={href} className="text-primary font-semibold underline">Continue</a>
      </span>
    </p>
  );
}
