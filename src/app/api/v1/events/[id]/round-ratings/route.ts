import { route } from "@/server/http/handler";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { roundRatingsQuerySchema } from "@/server/modules/live/live.schemas";
import { liveService } from "@/server/modules/live/live.service";
import { assertManages } from "@/server/modules/portal/portal.access";

// GET /api/v1/events/:id/round-ratings?roundId= →
// { data: RoundRatingSummary[] } (admin; audience average per performer)
export const GET = route(
  {
    params: eventIdParamsSchema,
    query: roundRatingsQuerySchema,
  },
  async ({ params, query, user }) => {
    await assertManages(user, params.id);
    return liveService.roundRatings(params.id, query.roundId);
  },
);
