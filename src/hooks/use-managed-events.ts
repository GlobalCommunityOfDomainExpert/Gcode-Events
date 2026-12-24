"use client";

import { useCallback, useEffect, useState } from "react";
import { v1Request } from "@/lib/api/client";
import { isAdmin, type Session } from "@/lib/auth/session";

// Who sees the organizer area, and which events in it: admins everything,
// anyone else only events they organize or co-organize. For navigation only;
// every organizer API checks this again on the server.

let inFlight: { userId: string; ids: Promise<number[]> } | null = null;

// Shell, layout and page ask at the same moment; they share one request.
function load(userId: string): Promise<number[]> {
  if (inFlight?.userId !== userId) {
    const ids = v1Request<number[]>("/me/managed-events").finally(() => {
      inFlight = null;
    });
    inFlight = { userId, ids };
  }
  return inFlight.ids;
}

export function useManagedEvents(session: Session | null) {
  const admin = isAdmin(session);
  const userId = session && !admin ? String(session.userId) : null;
  const [result, setResult] = useState<{
    userId: string;
    ids: Set<string> | null; // null: the lookup failed
  } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    load(userId).then(
      (ids) => {
        if (!cancelled) setResult({ userId, ids: new Set(ids.map(String)) });
      },
      () => {
        if (!cancelled) setResult({ userId, ids: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const mine = result && result.userId === userId ? result : null;
  const ids = mine?.ids ?? null;
  const manages = useCallback(
    (eventId: string | number) => admin || (ids?.has(String(eventId)) ?? false),
    [admin, ids],
  );
  return {
    isAdmin: admin,
    loading: !!userId && !mine,
    failed: !!mine && !mine.ids,
    canOrganize: admin || (ids?.size ?? 0) > 0,
    manages,
  };
}
