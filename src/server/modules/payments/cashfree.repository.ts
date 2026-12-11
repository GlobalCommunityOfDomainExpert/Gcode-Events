import "server-only";
import { DatabaseError } from "@/infrastructure/database/errors";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for Cashfree orders (GCODE_PAYMENT_ORDERS_CF), webhook audit rows
// (GCODE_PAYMENT_EVENTS_CF) and coupon redemptions, for the Node payments
// path. Every statement auto-commits on its own: the order "claim" in
// finalize relies on each step being published immediately, as the
// package's COMMITs were. Amounts are stored in paise.

export type OrderRow = {
  event_id: number;
  cf_order_id: string;
  cf_env: string;
  status: string;
  user_id: string | null;
  email: string;
  full_name: string | null;
  phone: string | null;
  category: string;
  quantity: number;
  amount: number;
  coupon_id: number | null;
  participant_id: number | null;
};

export type OrderEventRow = {
  ticket_price: number | null;
  participant_price: number | null;
  max_attendees: number | null;
  max_tickets_per_registration: number | null;
  participant_capacity: number | null;
  participant_max_tickets_per_registration: number | null;
  attendee_registration_enabled: number | null;
  participant_registration_enabled: number | null;
  is_external: number | null;
  status_code: string | null;
  attendee_not_open: number;
  attendee_closed: number;
  participant_not_open: number;
  participant_closed: number;
};

const ORDER_COLUMNS = `event_id, cf_order_id, cf_env, status, CAST(user_id AS VARCHAR(40)) AS user_id,
  email, full_name, phone, category, quantity, amount, coupon_id, participant_id`;

export function createCashfreeRepository(source: DbSource = standalone) {
  return {
    async account(userId: string) {
      const db = await source();
      return db.queryOne<{ email: string; full_name: string | null; phone: string | null }>(
        "SELECT email, full_name, phone FROM gcode_users WHERE user_id = :userId",
        { userId },
      );
    },

    async orderEvent(eventId: number): Promise<OrderEventRow | null> {
      const db = await source();
      const flag = (col: string, cmp: string) =>
        `CASE WHEN e.${col} IS NOT NULL AND CURRENT_TIMESTAMP ${cmp} e.${col} THEN 1 ELSE 0 END`;
      return db.queryOne<OrderEventRow>(
        `SELECT e.ticket_price, e.participant_price, e.max_attendees,
                e.max_tickets_per_registration, e.participant_capacity,
                e.participant_max_tickets_per_registration,
                e.attendee_registration_enabled, e.participant_registration_enabled,
                e.is_external, s.status_code,
                ${flag("registration_start", "<")} AS attendee_not_open,
                ${flag("registration_deadline", ">")} AS attendee_closed,
                ${flag("participant_registration_start", "<")} AS participant_not_open,
                ${flag("participant_registration_deadline", ">")} AS participant_closed
           FROM events e LEFT JOIN event_status s ON s.id = e.status_id
          WHERE e.id = :eventId`,
        { eventId },
      );
    },

    // An active registration for this person (the package's find_registration).
    async findRegistration(
      eventId: number,
      userId: string | null,
      email: string | null,
    ): Promise<number | null> {
      const db = await source();
      const row = await db.queryOne<{ id: number | null }>(
        `SELECT MIN(ep.id) AS id
           FROM gcode_event_participants ep
           JOIN gcode_users u ON u.user_id = ep.user_id
          WHERE ep.event_id = :eventId AND ep.active = 'Y' AND ep.status <> 'CANCELLED'
            AND ((:userId IS NOT NULL AND u.user_id = :userId)
                 OR (:email IS NOT NULL AND u.email = :email))`,
        { eventId, userId, email },
      );
      return row?.id ?? null;
    },

    // A guest may pay with an email that has an account, or a verified OTP.
    async emailIsKnown(email: string): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne(
        `SELECT 1 AS found
          WHERE EXISTS (SELECT 1 FROM gcode_users WHERE email = :email)
             OR EXISTS (SELECT 1 FROM gcode_pending_users
                         WHERE email = :email AND is_verified = 'Y')`,
        { email },
      );
      return row !== null;
    },

    // Tickets taken (active registrations) and held (other people's open,
    // unexpired orders) in a category.
    async taken(eventId: number, category: string, email: string) {
      const db = await source();
      const row = await db.queryOne<{ booked: number; held: number }>(
        `SELECT
           (SELECT COALESCE(SUM(quantity), 0) FROM gcode_event_participants
             WHERE event_id = :eventId AND active = 'Y' AND category = :category) AS booked,
           (SELECT COALESCE(SUM(quantity), 0) FROM gcode_payment_orders_cf
             WHERE event_id = :eventId AND category = :category
               AND status IN ('CREATED', 'PROCESSING') AND expires_on > CURRENT_TIMESTAMP
               AND LOWER(email) <> LOWER(:email)) AS held`,
        { eventId, category, email },
      );
      return { booked: row?.booked ?? 0, held: row?.held ?? 0 };
    },

    // An identical order still open for 5+ minutes (double click, refresh).
    async reusableOrder(o: {
      eventId: number;
      email: string;
      category: string;
      quantity: number;
      amountPaise: number;
      couponId: number | null;
      env: string;
    }): Promise<{ cf_order_id: string; payment_session_id: string } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT cf_order_id, payment_session_id FROM gcode_payment_orders_cf
          WHERE event_id = :eventId AND LOWER(email) = LOWER(:email)
            AND category = :category AND quantity = :quantity
            AND amount = :amountPaise AND COALESCE(coupon_id, -1) = COALESCE(:couponId, -1)
            AND status = 'CREATED' AND cf_env = :env
            AND expires_on > CURRENT_TIMESTAMP + INTERVAL '5' MINUTE
            AND payment_session_id IS NOT NULL
          ORDER BY created_on DESC FETCH FIRST 1 ROW ONLY`,
        o,
      );
    },

    async insertOrder(o: {
      eventId: number;
      cfOrderId: string;
      paymentSessionId: string;
      userId: string | null;
      quantity: number;
      originalPaise: number;
      amountPaise: number;
      email: string;
      fullName: string | null;
      phone: string;
      category: string;
      couponId: number | null;
      expiresOn: Date;
      env: string;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_payment_orders_cf (
           event_id, cf_order_id, payment_session_id, user_id, quantity,
           original_amount, amount, currency, status, email, full_name, phone,
           category, coupon_id, expires_on, cf_env)
         VALUES (
           :eventId, :cfOrderId, :paymentSessionId, :userId, :quantity,
           :originalPaise, :amountPaise, 'INR', 'CREATED', :email, :fullName, :phone,
           :category, :couponId, :expiresOn, :env)`,
        o,
      );
    },

    async order(cfOrderId: string): Promise<OrderRow | null> {
      const db = await source();
      return db.queryOne<OrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM gcode_payment_orders_cf WHERE cf_order_id = :cfOrderId`,
        { cfOrderId },
      );
    },

    // ── finalize's claim ───────────────────────────────────────────────

    // Compare-and-set to PROCESSING. False when someone else holds it.
    async claim(cfOrderId: string, paymentId: string | null): Promise<boolean> {
      const db = await source();
      return (
        (await db.execute(
          `UPDATE gcode_payment_orders_cf
              SET status = 'PROCESSING',
                  cf_payment_id = COALESCE(:paymentId, cf_payment_id),
                  updated_on = CURRENT_TIMESTAMP
            WHERE cf_order_id = :cfOrderId
              AND status IN ('CREATED', 'FAILED', 'EXPIRED')`,
          { cfOrderId, paymentId },
        )) > 0
      );
    },

    // Takes over a claim stuck in PROCESSING for 2+ minutes (crashed worker).
    async reclaimStale(cfOrderId: string): Promise<boolean> {
      const db = await source();
      return (
        (await db.execute(
          `UPDATE gcode_payment_orders_cf SET updated_on = CURRENT_TIMESTAMP
            WHERE cf_order_id = :cfOrderId AND status = 'PROCESSING'
              AND updated_on < CURRENT_TIMESTAMP - INTERVAL '2' MINUTE`,
          { cfOrderId },
        )) > 0
      );
    },

    async markPaid(cfOrderId: string, participantId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_payment_orders_cf
            SET status = 'PAID', participant_id = :participantId,
                paid_on = CURRENT_TIMESTAMP, updated_on = CURRENT_TIMESTAMP
          WHERE cf_order_id = :cfOrderId`,
        { cfOrderId, participantId },
      );
    },

    // Charged but not registered: needs a manual refund.
    async markUnregistered(cfOrderId: string, reason: string): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_payment_orders_cf
            SET status = 'PAID_UNREGISTERED', failure_reason = :reason,
                updated_on = CURRENT_TIMESTAMP
          WHERE cf_order_id = :cfOrderId`,
        { cfOrderId, reason: reason.slice(0, 1000) },
      );
    },

    async markExpired(cfOrderId: string): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_payment_orders_cf SET status = 'EXPIRED', updated_on = CURRENT_TIMESTAMP
          WHERE cf_order_id = :cfOrderId AND status = 'CREATED'`,
        { cfOrderId },
      );
    },

    // ── coupons ────────────────────────────────────────────────────────

    // One redemption per (coupon, email); a repeat (retried webhook) is a
    // no-op. Returns whether it was new.
    async recordRedemption(
      couponId: number,
      email: string,
      orderId: string | null,
    ): Promise<boolean> {
      const db = await source();
      try {
        await db.execute(
          `INSERT INTO gcode_coupon_redemptions (coupon_id, email, order_id)
           VALUES (:couponId, :email, :orderId)`,
          { couponId, email, orderId },
        );
      } catch (err) {
        if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") return false;
        throw err;
      }
      await db.execute(
        "UPDATE gcode_coupons SET redemption_count = redemption_count + 1 WHERE id = :couponId",
        { couponId },
      );
      return true;
    },

    // ── webhook audit ──────────────────────────────────────────────────

    async logWebhook(e: {
      orderId: string | null;
      type: string | null;
      idempotencyKey: string | null;
      signatureOk: boolean;
      processed: boolean;
      note: string;
      payload: string | null;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_payment_events_cf
           (cf_order_id, event_type, cf_event_id, signature_ok, processed,
            result_note, payload)
         VALUES (:orderId, :type, :idempotencyKey, :signatureOk, :processed,
                 :note, :payload)`,
        {
          orderId: e.orderId,
          type: e.type,
          idempotencyKey: e.idempotencyKey,
          signatureOk: e.signatureOk ? "Y" : "N",
          processed: e.processed ? "Y" : "N",
          note: e.note.slice(0, 1000),
          payload: e.payload,
        },
      );
    },
  };
}

export const cashfreeRepository = createCashfreeRepository();
