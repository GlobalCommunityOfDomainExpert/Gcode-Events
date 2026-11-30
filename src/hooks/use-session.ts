"use client";

import { useSyncExternalStore } from "react";
import { syncSession } from "@/lib/api/auth";
import { getSession, Session, subscribeSession } from "@/lib/auth/session";

// getSession() reads localStorage, which doesn't exist during SSR — the
// server snapshot is always null, and React re-renders with the real client
// value immediately after hydration. Re-renders when the snapshot changes
// (sign-in/out here, in another tab, or the server check in syncSession).
function subscribe(onChange: () => void) {
  void syncSession();
  return subscribeSession(onChange);
}

function getServerSnapshot(): Session | null {
  return null;
}

// getSession() builds a new object literal every call — useSyncExternalStore
// requires getSnapshot to return a referentially stable value when nothing
// actually changed, or it re-renders forever trying to "settle". Cache the
// last object and only replace it when the session actually differs.
let cachedKey: string | null = null;
let cachedSession: Session | null = null;

function getSnapshot(): Session | null {
  const session = getSession();
  const key = session
    ? `${session.userId}|${session.roleName}|${session.expiresAt}`
    : null;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedSession = session;
  }
  return cachedSession;
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
