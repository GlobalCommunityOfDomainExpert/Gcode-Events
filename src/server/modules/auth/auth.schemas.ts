import { z } from "zod";

// API contract for /api/v1/auth/*. Shared with src/lib/api/auth.ts.

// Emails are trimmed but NOT lower-cased: GCODE_PENDING_USERS is matched by
// exact email (here and inside the participant packages that check guest
// verification), so changing case would break registration.
const email = z
  .string()
  .trim()
  .min(3)
  .max(320)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, "Valid email is required");

export const guestOtpSchema = z.object({
  email,
  fullName: z.string().trim().max(200).optional(),
});

export const verifyOtpSchema = z.object({
  email,
  code: z.string().trim().min(4).max(10),
  // Sent by the UI (REGISTRATION / guest) but not used by the check.
  purpose: z.string().optional(),
});

// What the browser learns about the signed-in user. Not a credential — the
// real session is the httpOnly cookie — just enough for the UI.
export interface AuthUser {
  userId: string;
  role: string;
  fullName: string;
  email: string;
  // ISO timestamp the session cookie expires at.
  expiresAt: string;
}

export interface MessageResult {
  message: string;
}
