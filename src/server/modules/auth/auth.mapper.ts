import "server-only";
import type { SessionUser } from "@/server/auth/session";
import type { AuthUser } from "./auth.schemas";

export function toAuthUser(
  user: SessionUser & { expiresAt: string },
): AuthUser {
  return {
    userId: user.userId,
    role: user.role,
    fullName: user.fullName,
    email: user.email ?? "",
    expiresAt: user.expiresAt,
  };
}
