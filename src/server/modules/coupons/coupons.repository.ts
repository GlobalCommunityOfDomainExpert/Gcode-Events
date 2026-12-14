import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_COUPONS. The rules that used to live in
// GCODE_COUPONS_API are in coupons.service.ts; the package is no longer used
// by events' own code (GCODE_CASHFREE_PAYMENTS_API still calls it
// internally until payments is ported). Redemption happens inside
// create_order / the webhook, not here.

export type CouponRow = {
  id: number;
  event_id: number;
  code: string;
  discount_type: string;
  discount_value: number;
  max_redemptions: number | null;
  redemption_count: number;
  valid_from: Date | null;
  valid_to: Date | null;
  is_active: number;
  created_on: Date;
  computed_status: string;
};

export interface CreateCouponInput {
  eventId: number;
  code: string;
  discountType: string;
  discountValue: number;
  maxRedemptions: number | null;
  // UTC wall-clock "yyyy-mm-ddThh:mi:ss": the columns are plain TIMESTAMPs
  // compared with CURRENT_TIMESTAMP, which runs in UTC on this database.
  validFrom: string | null;
  validTo: string | null;
  createdBy: string;
}

// A coupon as validation sees it. The window flags are worked out against
// the database clock, as the package did.
export type CouponCheckRow = {
  id: number;
  discount_type: string;
  discount_value: number;
  is_active: number;
  not_yet_valid: number;
  expired: number;
  max_redemptions: number | null;
  redemption_count: number;
};

const UTC_STAMP = `'YYYY-MM-DD"T"HH24:MI:SS'`;

export function createCouponsRepository(source: DbSource = standalone) {
  return {
    async listByEvent(eventId: number): Promise<CouponRow[]> {
      const db = await source();
      const { rows } = await db.query<CouponRow>(
        `SELECT c.id, c.event_id, c.code, c.discount_type, c.discount_value,
                c.max_redemptions, c.redemption_count, c.valid_from, c.valid_to,
                c.is_active, c.created_on,
                CASE
                  WHEN c.is_active = 0 THEN 'INACTIVE'
                  WHEN c.valid_to IS NOT NULL AND c.valid_to < CURRENT_TIMESTAMP THEN 'EXPIRED'
                  WHEN c.valid_from IS NOT NULL AND c.valid_from > CURRENT_TIMESTAMP THEN 'SCHEDULED'
                  WHEN c.max_redemptions IS NOT NULL
                   AND c.redemption_count >= c.max_redemptions THEN 'EXHAUSTED'
                  ELSE 'ACTIVE'
                END AS computed_status
           FROM gcode_coupons c
          WHERE c.event_id = :eventId
          ORDER BY c.created_on DESC`,
        { eventId },
      );
      return rows;
    },

    async getEventId(id: number): Promise<number | null> {
      const db = await source();
      const row = await db.queryOne<{ event_id: number }>(
        "SELECT event_id FROM gcode_coupons WHERE id = :id",
        { id },
      );
      return row?.event_id ?? null;
    },

    async create(input: CreateCouponInput): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_coupons (
           event_id, code, discount_type, discount_value,
           max_redemptions, valid_from, valid_to, created_by)
         VALUES (
           :eventId, :code, :discountType, :discountValue, :maxRedemptions,
           TO_TIMESTAMP(:validFrom, ${UTC_STAMP}),
           TO_TIMESTAMP(:validTo, ${UTC_STAMP}),
           :createdBy)
         RETURNING id INTO :id`,
        { ...input, id: { out: "number" } },
      );
      return out.id;
    },

    async deactivate(id: number): Promise<void> {
      const db = await source();
      await db.execute("UPDATE gcode_coupons SET is_active = 0 WHERE id = :id", {
        id,
      });
    },

    async findUserEmail(userId: string): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ email: string }>(
        "SELECT email FROM gcode_users WHERE user_id = :userId",
        { userId },
      );
      return row?.email ?? null;
    },

    // `code` must already be upper-cased (codes are stored that way).
    async findForCheck(eventId: number, code: string): Promise<CouponCheckRow | null> {
      const db = await source();
      return db.queryOne<CouponCheckRow>(
        `SELECT id, discount_type, discount_value, is_active,
                CASE WHEN valid_from IS NOT NULL AND valid_from > CURRENT_TIMESTAMP
                     THEN 1 ELSE 0 END AS not_yet_valid,
                CASE WHEN valid_to IS NOT NULL AND valid_to < CURRENT_TIMESTAMP
                     THEN 1 ELSE 0 END AS expired,
                max_redemptions, redemption_count
           FROM gcode_coupons
          WHERE event_id = :eventId AND code = :code`,
        { eventId, code },
      );
    },

    async hasRedeemed(couponId: number, email: string): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne(
        `SELECT 1 AS found FROM gcode_coupon_redemptions
          WHERE coupon_id = :couponId AND LOWER(email) = LOWER(:email)
          FETCH FIRST 1 ROW ONLY`,
        { couponId, email },
      );
      return row !== null;
    },

    // The event's price for one ticket of the category; null when unset.
    async unitPrice(eventId: number, category: string): Promise<number | null> {
      const db = await source();
      const row = await db.queryOne<{ price: number | null }>(
        `SELECT CASE WHEN :category = 'PARTICIPANT' THEN participant_price
                     ELSE ticket_price END AS price
           FROM events WHERE id = :eventId`,
        { eventId, category },
      );
      return row?.price ?? null;
    },
  };
}

export type CouponsRepository = ReturnType<typeof createCouponsRepository>;

export const couponsRepository = createCouponsRepository();
