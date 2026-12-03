import { route } from "@/server/http/handler";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { setPerformerSchema } from "@/server/modules/live/live.schemas";
import { liveService } from "@/server/modules/live/live.service";
import { assertManages } from "@/server/modules/portal/portal.access";

// PUT /api/v1/events/:id/live-state/performer → { data: LiveState } (admin)
// Brings a Participant-category entry on stage; the rating window stays
// closed until ../rating-window.
export const PUT = route(
  { params: eventIdParamsSchema, body: setPerformerSchema },
  async ({ params, body, user }) => {
    await assertManages(user, params.id);
    return liveService.setPerformer(
      params.id,
      body.participantId,
      body.roundId,
    );
  },
);
