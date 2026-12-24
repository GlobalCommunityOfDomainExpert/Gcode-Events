import { route } from "@/server/http/handler";
import { noContent } from "@/server/http/responses";
import {
  couponIdParamsSchema,
  updateCouponSchema,
} from "@/server/modules/coupons/coupons.schemas";
import { couponsService } from "@/server/modules/coupons/coupons.service";
import { assertManages } from "@/server/modules/portal/portal.access";
import { couponsRepository } from "@/server/modules/coupons/coupons.repository";

// PATCH /api/v1/coupons/:id { active: false } → 204 (admin; deactivates,
// redemptions already made are kept)
export const PATCH = route(
  { params: couponIdParamsSchema, body: updateCouponSchema },
  async ({ params, user }) => {
    await assertManages(user, () => couponsRepository.getEventId(params.id));

    await couponsService.deactivate(params.id);
    return noContent();
  },
);
