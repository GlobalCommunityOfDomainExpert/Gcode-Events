import { route } from "@/server/http/handler";
import { noContent } from "@/server/http/responses";
import { participantIdParamsSchema } from "@/server/modules/participants/participants.schemas";
import { participantsService } from "@/server/modules/participants/participants.service";
import { assertManages } from "@/server/modules/portal/portal.access";
import { participantsRepository } from "@/server/modules/participants/participants.repository";

// GET /api/v1/participants/:id → { data: ParticipantSummary } (no contact
// details — reachable from the registration link)
export const GET = route(
  { auth: "public", params: participantIdParamsSchema },
  async ({ params }) => participantsService.get(params.id),
);

// DELETE /api/v1/participants/:id → 204 (admin; soft cancel, history kept)
export const DELETE = route(
  { params: participantIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(
      user,
      async () => (await participantsRepository.getById(params.id))?.event_id,
    );

    await participantsService.cancel(params.id);
    return noContent();
  },
);
