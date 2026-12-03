import { route } from "@/server/http/handler";
import { participantIdParamsSchema } from "@/server/modules/participants/participants.schemas";
import { participantsService } from "@/server/modules/participants/participants.service";
import { assertManages } from "@/server/modules/portal/portal.access";
import { participantsRepository } from "@/server/modules/participants/participants.repository";

// GET /api/v1/participants/:id/youtube-tracks → { data: YoutubeTrack[] } (admin — the
// organizer's attendee drawer)
export const GET = route(
  { params: participantIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(
      user,
      async () => (await participantsRepository.getById(params.id))?.event_id,
    );
    return participantsService.youtubeTracks(params.id);
  },
);
