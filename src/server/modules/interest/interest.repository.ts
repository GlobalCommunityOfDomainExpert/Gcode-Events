import "server-only";
import { DatabaseError } from "@/infrastructure/database/errors";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_EVENT_INTEREST. The rules that used to live in
// GCODE_EVENT_INTEREST_API.express_interest are in interest.service.ts; the
// package is no longer used by events. EMAIL is stored lower-cased and is
// unique per event (UQ_GCODE_EVENT_INTEREST).

export function createInterestRepository(source: DbSource = standalone) {
  return {
    async findUserEmail(userId: string): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ email: string }>(
        "SELECT LOWER(email) AS email FROM gcode_users WHERE user_id = TO_NUMBER(:userId)",
        { userId },
      );
      return row?.email ?? null;
    },

    async findUserIdByEmail(email: string): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ user_id: string }>(
        `SELECT TO_CHAR(user_id) AS user_id FROM gcode_users
          WHERE LOWER(email) = :email FETCH FIRST 1 ROW ONLY`,
        { email },
      );
      return row?.user_id ?? null;
    },

    // A guest OTP (POST /auth/guest-otp + verify) that hasn't expired.
    async hasVerifiedOtp(email: string): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne(
        `SELECT 1 AS found FROM gcode_pending_users
          WHERE LOWER(email) = :email AND is_verified = 'Y'
            AND expires_at > SYSTIMESTAMP
          FETCH FIRST 1 ROW ONLY`,
        { email },
      );
      return row !== null;
    },

    // False when (event, email) already has a row.
    async insert(p: {
      eventId: number;
      email: string;
      phone: string | null;
      userId: string | null;
    }): Promise<boolean> {
      const db = await source();
      try {
        await db.execute(
          `INSERT INTO gcode_event_interest (event_id, email, phone, user_id)
           VALUES (:eventId, :email, :phone, TO_NUMBER(:userId))`,
          p,
        );
        return true;
      } catch (err) {
        if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION")
          return false;
        throw err;
      }
    },

    async updatePhone(eventId: number, email: string, phone: string) {
      const db = await source();
      await db.execute(
        `UPDATE gcode_event_interest SET phone = :phone
          WHERE event_id = :eventId AND email = :email`,
        { eventId, email, phone },
      );
    },
  };
}

export const interestRepository = createInterestRepository();
