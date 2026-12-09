"use client";

import { useEffect, useState } from "react";
import { Banner } from "./banner";
import { useSession } from "@/hooks/use-session";
import { EDIT_PROFILE_URL, PROFILE_API_URL } from "@/lib/base-path";

// Advisory's "finish your profile" reminder, shown in Events too. The number comes
// from Advisory itself (same domain, same sign-in), so the two never disagree.
// If it can't be read (no Advisory role, or Advisory isn't on this domain),
// nothing is shown.
export function ProfileNudge() {
  const signedIn = !!useSession();
  const [pct, setPct] = useState<number | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    const ctrl = new AbortController();
    fetch(PROFILE_API_URL, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { completion?: { pct?: unknown } } | null) => {
        const value = body?.completion?.pct;
        if (typeof value === "number") setPct(value);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [signedIn]);

  if (!signedIn || pct === null || pct >= 100) return null;

  return (
    <Banner tone="warning">
      <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span>
          Your profile is <b>{pct}% complete</b>. Others can’t find you until
          it’s finished and published.
        </span>
        <a
          href={EDIT_PROFILE_URL}
          className="text-primary font-bold underline underline-offset-2"
        >
          Finish profile
        </a>
      </span>
    </Banner>
  );
}
