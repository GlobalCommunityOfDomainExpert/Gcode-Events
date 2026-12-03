import { route } from "@/server/http/handler";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { liveService } from "@/server/modules/live/live.service";
import { assertManages } from "@/server/modules/portal/portal.access";

// POST /api/v1/events/:id/rating-links → { data: { sent } } (admin)
// Emails every Attendee registration its personal rating link.
export const POST = route(
  { params: eventIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(user, params.id);
    return liveService.sendRatingLinks(params.id);
  },
);
