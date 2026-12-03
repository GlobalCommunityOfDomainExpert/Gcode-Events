import { route } from "@/server/http/handler";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { liveService } from "@/server/modules/live/live.service";
import { assertManages } from "@/server/modules/portal/portal.access";

// GET /api/v1/events/:id/performed-participants →
// { data: PerformedParticipant[] } (admin; everyone who has been on stage)
export const GET = route(
  { params: eventIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(user, params.id);
    return liveService.performed(params.id);
  },
);
