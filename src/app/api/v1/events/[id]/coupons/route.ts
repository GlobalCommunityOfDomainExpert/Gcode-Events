import { route } from "@/server/http/handler";
import { created } from "@/server/http/responses";
import { createCouponSchema } from "@/server/modules/coupons/coupons.schemas";
import { couponsService } from "@/server/modules/coupons/coupons.service";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { assertManages } from "@/server/modules/portal/portal.access";

// GET /api/v1/events/:id/coupons → { data: Coupon[] } (admin)
export const GET = route(
  { params: eventIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(user, params.id);
    return couponsService.list(params.id);
  },
);

// POST /api/v1/events/:id/coupons → 201 { data: { id } } (admin)
export const POST = route(
  { params: eventIdParamsSchema, body: createCouponSchema },
  async ({ params, body, user }) => {
    await assertManages(user, params.id);
    return created(await couponsService.create(params.id, body, user));
  },
);
