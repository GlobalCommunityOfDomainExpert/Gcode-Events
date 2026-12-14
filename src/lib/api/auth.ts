import { v1Request } from "./client";
import { clearSession, setSession } from "@/lib/auth/session";
import type {
  AuthUser,
  MessageResult,
} from "@/server/modules/auth/auth.schemas";

// /api/v1/auth/*. Request/response shapes come from the shared contract in
// src/server/modules/auth/auth.schemas.ts. Signing in, signing up and
// password resets happen on gcode.in (GCODE-Landing-Page); this app only
// reads the shared session, verifies guest emails and signs out.

// Guest checkout email verification — no account is created.
export function sendGuestOtp(
  email: string,
  fullName?: string,
): Promise<MessageResult> {
  return v1Request("/auth/guest-otp", {
    method: "POST",
    body: { email, fullName },
  });
}

export function verifyOtp(
  email: string,
  code: string,
  purpose: string,
): Promise<MessageResult> {
  return v1Request("/auth/verify-otp", {
    method: "POST",
    body: { email, code, purpose },
  });
}

let synced: Promise<void> | null = null;

// The snapshot only mirrors the cookie, and the cookie can change without this app knowing: signing in or out on
// gcode.in or in Advisory (same domain, same gcode_session cookie), or the server ending the session. So once per page
// load, ask the server who is signed in and make the snapshot match. Callers can await it before deciding someone is
// signed out.
export function syncSession(): Promise<void> {
  synced ??= v1Request<AuthUser | null>("/auth/me", { cache: "no-store" })
    .then((user) => (user ? setSession(user) : clearSession()))
    // Network error: keep whatever we had; the server still checks the cookie on every request.
    .catch(() => {});
  return synced;
}

export async function signOut(): Promise<void> {
  clearSession();
  // Best effort: the local profile is already gone, and an expired cookie
  // is rejected server-side anyway.
  await v1Request("/auth/sign-out", { method: "POST" }).catch(() => {});
}
