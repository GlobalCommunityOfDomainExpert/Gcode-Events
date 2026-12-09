import "server-only";
import { DatabaseError } from "@/infrastructure/database/errors";
import { standalone, type DbSource } from "@/server/db/transaction";
import { sessionUserSql } from "@/server/db/dialect";

// Plain SQL for registrations. The rules that used to live in
// GCODE_EVENT_PARTICIPANTS_API are in registration.ts and
// participants.service.ts; the package is no longer used by events (the
// payments package still calls it internally until payments is ported).

export interface MyParticipationRow {
  participant_id: number;
  event_id: number;
  event_name: string;
  event_type_id: number;
  mode_of_event_id: number;
  status_id: number;
  start_date: Date | null;
  city: string | null;
  address: string | null;
  ticket_price: number | null;
  participant_price: number | null;
  cover_image_url: string | null;
  quantity: number;
  status: string | null;
  active: string;
  applied_on: Date;
  category: string | null;
  [key: string]: unknown;
}

// Columns of get_participant / list_by_event cursors.
export interface ParticipantRow {
  id: number;
  event_id: number;
  user_id: string | null;
  user_name: string | null;
  quantity: number;
  status: string | null;
  active: string | null;
  applied_on: Date | null;
  email: string | null;
  phone: string | null;
  role_name: string | null;
  category: string | null;
  audio_submission_url: string | null;
  audio_submitted_on: Date | null;
  is_speaker?: number;
  complimentary?: number;
  [key: string]: unknown;
}

// What a registration needs from its event; the window flags are worked out
// against the database clock.
export type RegistrationEventRow = {
  title: string;
  start_date: Date | null;
  city: string | null;
  venue_address: string | null;
  attendee_label: string | null;
  participant_label: string | null;
  ticket_price: number | null;
  participant_price: number | null;
  max_attendees: number | null;
  max_tickets_per_registration: number | null;
  participant_capacity: number | null;
  participant_max_tickets_per_registration: number | null;
  attendee_not_open: number;
  attendee_closed: number;
  participant_not_open: number;
  participant_closed: number;
};

export type AccountRow = {
  user_id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  is_phone_verified: string | null;
};

const ACCOUNT_COLUMNS = `CAST(user_id AS VARCHAR(40)) AS user_id, email, full_name, phone,
  is_phone_verified`;

// True when row `p` belongs to an accepted speaker of its event.
const SPEAKER_OF_P = `SELECT 1 FROM gcode_event_panelists sp
  WHERE sp.event_id = p.event_id AND sp.user_id = p.user_id
    AND sp.panelist_role = 'SPEAKER' AND sp.status = 'ACCEPTED'`;

// created_by on a ticket handed to a speaker. It keeps the ticket
// complimentary after the speaker is removed from the event.
export const SPEAKER_TICKET = "SPEAKER_INVITE";

// A complimentary ticket: one marked as above, or an attendee pass created
// when, or after, its holder accepted a speaker invite. One bought before that
// was paid for.
export const COMPLIMENTARY_P = `(p.created_by = '${SPEAKER_TICKET}'
  OR (COALESCE(p.category, 'ATTENDEE') = 'ATTENDEE'
    AND EXISTS (${SPEAKER_OF_P} AND p.applied_on >= sp.responded_on)))`;

const PARTICIPANT_COLUMNS = `CASE WHEN EXISTS (${SPEAKER_OF_P}) THEN 1 ELSE 0 END AS is_speaker,
  CASE WHEN ${COMPLIMENTARY_P} THEN 1 ELSE 0 END AS complimentary, p.id, p.event_id, CAST(p.user_id AS VARCHAR(40)) AS user_id,
  p.user_name, p.quantity, p.status, p.active, p.applied_on, gu.email, gu.phone,
  gr.role_name, p.category, p.audio_submission_url, p.audio_submitted_on`;

const PARTICIPANT_FROM = `gcode_event_participants p
  LEFT JOIN gcode_users gu ON gu.user_id = p.user_id
  LEFT JOIN gcode_roles gr ON gr.role_id = gu.role_id`;

export function createParticipantsRepository(source: DbSource = standalone) {
  return {
    async listByUser(userId: string): Promise<MyParticipationRow[]> {
      const db = await source();
      const { rows } = await db.query<MyParticipationRow>(
        `SELECT p.id AS participant_id, p.event_id, e.title AS event_name,
                e.event_type_id, e.mode_of_event_id, e.status_id, e.start_date,
                e.city, e.venue_address AS address, e.ticket_price,
                e.participant_price, e.cover_image_url, p.quantity, p.status,
                p.active, p.applied_on, p.category
           FROM gcode_event_participants p
           JOIN events e ON e.id = p.event_id
          WHERE p.user_id = :userId
          ORDER BY e.start_date DESC NULLS LAST`,
        { userId },
      );
      return rows;
    },

    async listByEvent(eventId: number): Promise<ParticipantRow[]> {
      const db = await source();
      const { rows } = await db.query<ParticipantRow>(
        `SELECT ${PARTICIPANT_COLUMNS} FROM ${PARTICIPANT_FROM}
          WHERE p.event_id = :eventId ORDER BY p.applied_on DESC`,
        { eventId },
      );
      return rows;
    },

    async getById(id: number): Promise<ParticipantRow | null> {
      const db = await source();
      return db.queryOne<ParticipantRow>(
        `SELECT ${PARTICIPANT_COLUMNS} FROM ${PARTICIPANT_FROM} WHERE p.id = :id`,
        { id },
      );
    },

    // An active, non-cancelled registration for this person, if any.
    async findActiveRegistration(
      eventId: number,
      who: { userId?: string; email?: string },
    ): Promise<number | null> {
      const db = await source();
      const row = await db.queryOne<{ id: number }>(
        `SELECT MIN(p.id) AS id
           FROM gcode_event_participants p
           JOIN gcode_users u ON u.user_id = p.user_id
          WHERE p.event_id = :eventId AND p.active = 'Y' AND p.status <> 'CANCELLED'
            AND (u.user_id = :userId OR u.email = :email)`,
        { eventId, userId: who.userId ?? null, email: who.email ?? null },
      );
      return row?.id ?? null;
    },

    // ── registering (see registration.ts) ──────────────────────────────

    async registrationEvent(eventId: number): Promise<RegistrationEventRow | null> {
      const db = await source();
      const flag = (col: string, cmp: string) =>
        `CASE WHEN ${col} IS NOT NULL AND CURRENT_TIMESTAMP ${cmp} ${col} THEN 1 ELSE 0 END`;
      return db.queryOne<RegistrationEventRow>(
        `SELECT title, start_date, city, venue_address, attendee_label,
                participant_label, ticket_price, participant_price,
                max_attendees, max_tickets_per_registration, participant_capacity,
                participant_max_tickets_per_registration,
                ${flag("registration_start", "<")} AS attendee_not_open,
                ${flag("registration_deadline", ">")} AS attendee_closed,
                ${flag("participant_registration_start", "<")} AS participant_not_open,
                ${flag("participant_registration_deadline", ">")} AS participant_closed
           FROM events WHERE id = :eventId`,
        { eventId },
      );
    },

    // Tickets already taken in a category (active registrations).
    async booked(eventId: number, category: string): Promise<number> {
      const db = await source();
      const row = await db.queryOne<{ n: number }>(
        `SELECT COALESCE(SUM(quantity), 0) AS n FROM gcode_event_participants
          WHERE event_id = :eventId AND active = 'Y' AND category = :category`,
        { eventId, category },
      );
      return row?.n ?? 0;
    },

    async accountById(userId: string): Promise<AccountRow | null> {
      const db = await source();
      return db.queryOne<AccountRow>(
        `SELECT ${ACCOUNT_COLUMNS} FROM gcode_users WHERE user_id = :userId`,
        { userId },
      );
    },

    // The phone typed at registration, kept on the account only when it has none (never overwrites a verified number).
    async savePhoneIfEmpty(userId: string, phone: string): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_users SET phone = :phone
          WHERE user_id = TO_NUMBER(:userId) AND phone IS NULL`,
        { phone, userId },
      );
    },

    async accountByEmail(email: string): Promise<AccountRow | null> {
      const db = await source();
      return db.queryOne<AccountRow>(
        `SELECT ${ACCOUNT_COLUMNS} FROM gcode_users WHERE email = :email`,
        { email },
      );
    },

    // The guest OTP row: whether the email was verified, and whether a phone
    // was verified with it.
    async pendingSignUp(
      email: string,
    ): Promise<{ is_verified: string | null; is_phone_verified: string | null } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT is_verified, is_phone_verified FROM gcode_pending_users
          WHERE email = :email`,
        { email },
      );
    },

    // A light account for a guest. Null when one with the email appeared in
    // the meantime.
    async insertAccount(a: {
      email: string;
      fullName: string | null;
      phone: string | null;
      phoneVerified: string;
    }): Promise<string | null> {
      const db = await source();
      try {
        const out = await db.call<{ userId: string }>(
          `INSERT INTO gcode_users (email, full_name, phone, is_phone_verified)
           VALUES (:email, :fullName, :phone, :phoneVerified)
           RETURNING CAST(user_id AS VARCHAR(40)) INTO :userId`,
          { ...a, userId: { out: "string" } },
        );
        return out.userId;
      } catch (err) {
        if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") return null;
        throw err;
      }
    },

    async deletePendingSignUp(email: string): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM gcode_pending_users WHERE email = :email", {
        email,
      });
    },

    // created_by/updated_by are the database user, as the package wrote.
    async insertParticipant(p: {
      eventId: number;
      userId: string;
      userName: string | null;
      quantity: number;
      category: string;
      status: string;
      createdBy?: string;
    }): Promise<number> {
      const db = await source();
      const dbUser = sessionUserSql(db.driver);
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_participants (
           event_id, user_id, user_name, quantity, applied_on, status, active,
           category, created_by, created_on, updated_by, updated_on)
         VALUES (
           :eventId, :userId, :userName, :quantity, CURRENT_TIMESTAMP,
           :status, 'Y', :category, COALESCE(:createdBy, ${dbUser}), CURRENT_TIMESTAMP, ${dbUser},
           CURRENT_TIMESTAMP)
         RETURNING id INTO :id`,
        { ...p, createdBy: p.createdBy ?? null, id: { out: "number" } },
      );
      return out.id;
    },

    // Soft delete: status CANCELLED, active N (history is kept).
    // This user's active complimentary tickets with no payment behind them:
    // neither a Cashfree order nor a UPI claim points at the ticket.
    async freeSpeakerTickets(
      eventId: number,
      userId: string,
    ): Promise<number[]> {
      const db = await source();
      const { rows } = await db.query<{ id: number }>(
        `SELECT p.id FROM gcode_event_participants p
          WHERE p.event_id = :eventId AND p.user_id = :userId
            AND p.active = 'Y' AND ${COMPLIMENTARY_P}
            AND NOT EXISTS (SELECT 1 FROM gcode_payment_orders_cf o
                             WHERE o.participant_id = p.id)
            AND NOT EXISTS (SELECT 1 FROM gcode_upi_payment_claims u
                             WHERE u.participant_id = p.id)`,
        { eventId, userId },
      );
      return rows.map((r) => Number(r.id));
    },

    async cancel(id: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_event_participants
            SET status = 'CANCELLED', active = 'N',
                updated_by = ${sessionUserSql(db.driver)}, updated_on = CURRENT_TIMESTAMP
          WHERE id = :id`,
        { id },
      );
    },

    // ── audio submission ───────────────────────────────────────────────

    // The 24 h after the participant registration deadline (or, with none,
    // after registering) are the submission window. Null: no registration.
    async submissionWindow(
      id: number,
    ): Promise<{ event_id: number; is_open: number } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT p.event_id,
                CASE WHEN CURRENT_TIMESTAMP >
                          COALESCE(e.participant_registration_deadline, p.applied_on)
                          + INTERVAL '24' HOUR
                     THEN 0 ELSE 1 END AS is_open
           FROM gcode_event_participants p
           JOIN events e ON e.id = p.event_id
          WHERE p.id = :id`,
        { id },
      );
    },

    async saveAudio(id: number, url: string): Promise<Date | null> {
      const db = await source();
      const out = await db.call<{ submittedOn: Date | null }>(
        `UPDATE gcode_event_participants
            SET audio_submission_url = :url, audio_submitted_on = CURRENT_TIMESTAMP
          WHERE id = :id
          RETURNING audio_submitted_on INTO :submittedOn`,
        { id, url, submittedOn: { out: "date" } },
      );
      return out.submittedOn;
    },

    // Who a submission receipt goes to.
    async submitter(id: number): Promise<{
      full_name: string | null;
      event_id: number;
      event_title: string;
      email: string | null;
      phone: string | null;
      is_phone_verified: string | null;
    } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT p.user_name AS full_name, p.event_id, e.title AS event_title,
                u.email, u.phone, u.is_phone_verified
           FROM gcode_event_participants p
           JOIN events e ON e.id = p.event_id
           LEFT JOIN gcode_users u ON u.user_id = p.user_id
          WHERE p.id = :id`,
        { id },
      );
    },

    async answers(participantId: number) {
      const db = await source();
      const { rows } = await db.query<{
        question_id: number;
        option_id: number | null;
        answer_text: string | null;
      }>(
        `SELECT question_id, option_id, answer_text FROM participant_question_answers
          WHERE participant_id = :participantId ORDER BY id`,
        { participantId },
      );
      return rows;
    },

    async advancedAnswers(participantId: number) {
      const db = await source();
      const { rows } = await db.query<{
        setting_id: number;
        question_id: number;
        source_option_id: number | null;
        parent_adv_option_id: number | null;
        adv_option_id: number | null;
        is_other: number | null;
        answer_text: string | null;
      }>(
        `SELECT setting_id, question_id, source_option_id, parent_adv_option_id,
                adv_option_id, is_other, answer_text
           FROM gcode_event_adv_answers WHERE participant_id = :participantId ORDER BY id`,
        { participantId },
      );
      return rows;
    },

    // Full replace of the base answers (the old replace_answers).
    async replaceAnswers(
      participantId: number,
      items: { questionId: number; optionId?: number; answerText?: string }[],
    ): Promise<void> {
      const db = await source();
      await db.execute(
        "DELETE FROM participant_question_answers WHERE participant_id = :participantId",
        { participantId },
      );
      for (const a of items) {
        await db.execute(
          `INSERT INTO participant_question_answers
             (participant_id, question_id, option_id, answer_text)
           VALUES (:participantId, :questionId, :optionId, :answerText)`,
          {
            participantId,
            questionId: a.questionId,
            optionId: a.optionId ?? null,
            answerText: a.answerText ?? null,
          },
        );
      }
    },

    async youtubeTracks(participantId: number) {
      const db = await source();
      const { rows } = await db.query<{
        track_name: string;
        youtube_url: string;
        sort_order: number | null;
      }>(
        `SELECT track_name, youtube_url, sort_order FROM participant_youtube_tracks
          WHERE participant_id = :participantId ORDER BY sort_order NULLS LAST, id`,
        { participantId },
      );
      return rows;
    },

    async teamMembers(participantId: number) {
      const db = await source();
      const { rows } = await db.query<{
        member_name: string;
        sort_order: number | null;
      }>(
        `SELECT member_name, sort_order FROM participant_team_members
          WHERE participant_id = :participantId ORDER BY sort_order NULLS LAST, id`,
        { participantId },
      );
      return rows;
    },

    async eventExists(eventId: number): Promise<boolean> {
      const db = await source();
      return (
        (await db.queryOne(
          "SELECT 1 AS found FROM events WHERE id = :eventId",
          { eventId },
        )) !== null
      );
    },
  };
}

export type ParticipantsRepository = ReturnType<
  typeof createParticipantsRepository
>;
export const participantsRepository = createParticipantsRepository();
