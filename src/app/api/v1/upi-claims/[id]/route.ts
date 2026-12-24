import { route } from "@/server/http/handler";
import {
  reviewUpiClaimSchema,
  upiClaimIdParamsSchema,
} from "@/server/modules/upi-claims/upi-claims.schemas";
import { upiClaimsService } from "@/server/modules/upi-claims/upi-claims.service";
import { assertManages } from "@/server/modules/portal/portal.access";
import { upiClaimsRepository } from "@/server/modules/upi-claims/upi-claims.repository";

// PATCH /api/v1/upi-claims/:id { status } → { data: { participantId } }
// (admin). CONFIRMED registers the claimant; REJECTED just closes the claim.
export const PATCH = route(
  { params: upiClaimIdParamsSchema, body: reviewUpiClaimSchema },
  async ({ params, body, user }) => {
    await assertManages(
      user,
      async () => (await upiClaimsRepository.getById(params.id))?.event_id,
    );
    return upiClaimsService.review(params.id, body, user);
  },
);
