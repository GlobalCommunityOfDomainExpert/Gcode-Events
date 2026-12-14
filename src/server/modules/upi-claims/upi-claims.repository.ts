import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_UPI_PAYMENT_CLAIMS. The rules that used to live in
// GCODE_UPI_CLAIMS_API are in upi-claims.service.ts; the package is no longer
// used by events. reviewed_by is TO_CHAR'd: user ids exceed JS precision.

export type UpiClaimRow = {
  id: number;
  event_id: number;
  email: string;
  full_name: string;
  utr: string;
  amount_claimed: number;
  status: string;
  submitted_on: Date;
  reviewed_by: string | null;
  reviewed_on: Date | null;
  participant_id: number | null;
};

const COLUMNS = `id, event_id, email, full_name, utr, amount_claimed, status,
  submitted_on, CAST(reviewed_by AS VARCHAR(40)) AS reviewed_by, reviewed_on, participant_id`;

export function createUpiClaimsRepository(source: DbSource = standalone) {
  return {
    async listByEvent(eventId: number): Promise<UpiClaimRow[]> {
      const db = await source();
      const { rows } = await db.query<UpiClaimRow>(
        `SELECT ${COLUMNS} FROM gcode_upi_payment_claims
          WHERE event_id = :eventId ORDER BY submitted_on DESC`,
        { eventId },
      );
      return rows;
    },

    async getById(id: number): Promise<UpiClaimRow | null> {
      const db = await source();
      return db.queryOne<UpiClaimRow>(
        `SELECT ${COLUMNS} FROM gcode_upi_payment_claims WHERE id = :id`,
        { id },
      );
    },

    async submit(input: {
      eventId: number;
      email: string;
      fullName: string;
      utr: string;
      amountClaimed: number;
    }): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_upi_payment_claims
           (event_id, email, full_name, utr, amount_claimed)
         VALUES (:eventId, :email, :fullName, :utr, :amountClaimed)
         RETURNING id INTO :id`,
        { ...input, id: { out: "number" } },
      );
      return out.id;
    },

    // Moves a PENDING claim to `status`. False when it wasn't pending any
    // more (someone else reviewed it first).
    async review(
      id: number,
      status: "CONFIRMED" | "REJECTED",
      reviewerId: string,
    ): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE gcode_upi_payment_claims
            SET status = :status, reviewed_by = :reviewerId,
                reviewed_on = CURRENT_TIMESTAMP
          WHERE id = :id AND status = 'PENDING'`,
        { id, status, reviewerId },
      );
      return updated > 0;
    },

    // Undoes a confirmation whose registration couldn't be created.
    async reopen(id: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_upi_payment_claims
            SET status = 'PENDING', reviewed_by = NULL, reviewed_on = NULL
          WHERE id = :id AND status = 'CONFIRMED' AND participant_id IS NULL`,
        { id },
      );
    },

    async linkParticipant(id: number, participantId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_upi_payment_claims SET participant_id = :participantId
          WHERE id = :id`,
        { id, participantId },
      );
    },
  };
}

export const upiClaimsRepository = createUpiClaimsRepository();
