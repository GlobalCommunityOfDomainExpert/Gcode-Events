import { route } from "@/server/http/handler";
import { portalRepository } from "@/server/modules/portal/portal.repository";

// GET /api/v1/me/managed-events → { data: number[] }
// Events the signed-in user organizes or co-organizes. Admins manage every
// event and don't need to ask.
export const GET = route({}, async ({ user }) =>
  portalRepository.managedEventIds(user.userId),
);
