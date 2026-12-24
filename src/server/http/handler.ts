import "server-only";
import { createRoute } from "@globalcommunityofdomainexpert/http";
import { getSessionUser, isAdmin, type SessionUser } from "@/server/auth/session";
import { enforceRateLimits, type RateLimitRule } from "@/server/rate-limit/rate-limit";

// Wraps every /api/v1 handler so each route file is just "what to do", and
// auth, validation, error envelopes and logging happen the same way
// everywhere:
//
//   export const GET = route(
//     { auth: "admin", params: z.object({ id: z.coerce.number() }) },
//     async ({ params, user }) => eventsService.get(params.id, user),
//   );
//
// Returning a plain value sends `{ data: value }`; return a Response (e.g.
// from paginated()/created()) to control the shape or status yourself.
// The wrapper itself lives in the shared http package; this file plugs in
// Events' session and rate limiter.
export const route = createRoute<SessionUser, RateLimitRule>({
  getUser: getSessionUser,
  isAdmin,
  enforceRateLimits: (rules, { req, user, body }) =>
    enforceRateLimits(rules, { req, user, body }),
});
