import "server-only";
import { DatabaseError } from "@/infrastructure/database";
import type { SessionUser } from "@/server/auth/session";
import { AppError } from "@/server/http/errors";
import { eventsRepository } from "@/server/modules/events/events.repository";
import { istDayToUtcStamp, toCoupon } from "./coupons.mapper";
import { couponsRepository as repo } from "./coupons.repository";
import type {
  CouponQuote,
  CreateCouponBody,
  DiscountType,
  ValidateCouponBody,
} from "./coupons.schemas";

// Ported from GCODE_COUPONS_API. GCODE_CASHFREE_PAYMENTS_API.create_order
// still prices orders with the package's validate_coupon, so `check` below
// must keep giving the same answer until payments is ported too.

// Why a code can't be used (the package's p_error_code values).
export type QuoteError =
  | "NOT_FOUND"
  | "INACTIVE"
  | "NOT_YET_VALID"
  | "EXPIRED"
  | "EXHAUSTED"
  | "ALREADY_USED";

const QUOTE_ERRORS: Record<QuoteError, string> = {
  NOT_FOUND: "This coupon code isn't valid for this event.",
  INACTIVE: "This coupon is no longer active.",
  NOT_YET_VALID: "This coupon isn't active yet.",
  EXPIRED: "This coupon has expired.",
  EXHAUSTED: "This coupon has been fully redeemed.",
  ALREADY_USED: "You've already used this coupon.",
};

// Oracle NUMBER maths is exact decimal; trim the float noise JS adds
// (999 - 149.85 → 849.1500000000001) without rounding real fractions.
function money(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

type Check =
  | { error: QuoteError }
  | {
      error: null;
      couponId: number;
      discountType: DiscountType;
      discountValue: number;
      originalAmount: number;
      finalAmount: number;
    };

// validate_coupon: the first failing rule wins, in the package's order.
// Also prices paid orders (payments, Node path).
export async function checkCoupon(input: {
  eventId: number;
  code: string;
  category: string;
  quantity: number;
  email: string;
}): Promise<Check> {
  const coupon = await repo.findForCheck(input.eventId, input.code.toUpperCase());
  if (!coupon) return { error: "NOT_FOUND" };
  if (coupon.is_active === 0) return { error: "INACTIVE" };
  if (coupon.not_yet_valid) return { error: "NOT_YET_VALID" };
  if (coupon.expired) return { error: "EXPIRED" };
  if (
    coupon.max_redemptions !== null &&
    coupon.redemption_count >= coupon.max_redemptions
  )
    return { error: "EXHAUSTED" };
  if (await repo.hasRedeemed(coupon.id, input.email))
    return { error: "ALREADY_USED" };

  const unit =
    (await repo.unitPrice(input.eventId, input.category.toUpperCase())) ?? 0;
  const originalAmount = money(unit * input.quantity);
  const discount =
    coupon.discount_type === "PERCENT"
      ? (originalAmount * coupon.discount_value) / 100
      : coupon.discount_value;
  return {
    error: null,
    couponId: Number(coupon.id),
    discountType: coupon.discount_type as DiscountType,
    discountValue: coupon.discount_value,
    originalAmount,
    finalAmount: Math.max(0, money(originalAmount - discount)),
  };
}

async function assertEventExists(eventId: number) {
  if (!(await eventsRepository.exists(eventId)))
    throw AppError.notFound("Event");
}

export const couponsService = {
  // Organizer list (admin route).
  async list(eventId: number) {
    await assertEventExists(eventId);
    return (await repo.listByEvent(eventId)).map(toCoupon);
  },

  async create(eventId: number, body: CreateCouponBody, user: SessionUser) {
    await assertEventExists(eventId);
    try {
      const id = await repo.create({
        eventId,
        code: body.code.toUpperCase(),
        discountType: body.discountType.toUpperCase(),
        discountValue: body.discountValue,
        maxRedemptions: body.maxRedemptions ?? null,
        validFrom: body.validFrom ? istDayToUtcStamp(body.validFrom) : null,
        validTo: body.validTo ? istDayToUtcStamp(body.validTo, true) : null,
        createdBy: user.userId,
      });
      return { id };
    } catch (err) {
      if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") {
        throw new AppError(
          "CONFLICT",
          `A coupon with the code ${body.code} already exists for this event.`,
        );
      }
      throw err;
    }
  },

  async deactivate(id: number) {
    if ((await repo.getEventId(id)) === null) throw AppError.notFound("Coupon");
    await repo.deactivate(id);
  },

  // Price preview for the register page. Never trusted for the charge: the
  // order is priced again, coupon included, when it's created.
  async quote(
    eventId: number,
    body: ValidateCouponBody,
    user: SessionUser | null,
  ): Promise<CouponQuote> {
    // Signed in: the account's email, never one from the body.
    const email = user ? await repo.findUserEmail(user.userId) : body.email;
    if (!email) {
      if (user) throw new Error(`No account for user ${user.userId}`);
      throw AppError.badRequest("Enter your email to apply a coupon.");
    }
    const result = await checkCoupon({
      eventId,
      code: body.code,
      category: body.category,
      quantity: body.quantity,
      email,
    });
    if (result.error) {
      throw new AppError("BAD_REQUEST", QUOTE_ERRORS[result.error], {
        reason: result.error,
      });
    }
    return {
      couponId: result.couponId,
      discountType: result.discountType,
      discountValue: result.discountValue,
      originalAmount: result.originalAmount,
      finalAmount: result.finalAmount,
    };
  },
};
