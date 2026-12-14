import "server-only";
import { DatabaseError } from "@/infrastructure/database/errors";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for live state, ratings and reactions. The rules that used to
// live in GCODE_RATINGS_API are in live.service.ts; the package is no
// longer used by events. Time checks run against the database clock, as the
// package's did.

// Seconds a rating window stays open (the package's c_window_seconds).
export const RATING_WINDOW_SECONDS = 120;

export type LiveStateRow = {
  participant_id: number | null;
  participant_name: string | null;
  already_rated: number;
  window_closes_at: string | null; // "yyyy-mm-ddThh:mi:ssZ"
  avg_rating: number | null;
  rating_count: number;
  round_id: number | null;
  is_intermission: string;
};

export type RegistrationRow = { category: string | null; event_id: number };

export function createLiveRepository(source: DbSource = standalone) {
  return {
    // One query for the SSE poll. Everything about the performer is null
    // when nobody (or a since-deleted registration) is on stage; the
    // intermission flag stands on its own. No row → nothing ever set.
    async getState(
      eventId: number,
      attendeeId: number | null,
    ): Promise<LiveStateRow | null> {
      const db = await source();
      return db.queryOne<LiveStateRow>(
        `SELECT p.id AS participant_id,
                p.user_name AS participant_name,
                CASE WHEN p.id IS NOT NULL THEN s.round_id END AS round_id,
                COALESCE(s.is_intermission, 'N') AS is_intermission,
                CASE WHEN p.id IS NOT NULL AND s.rating_started_on IS NOT NULL
                     THEN TO_CHAR(s.rating_started_on
                                  + INTERVAL '${RATING_WINDOW_SECONDS}' SECOND,
                                  'YYYY-MM-DD"T"HH24:MI:SS') || 'Z'
                END AS window_closes_at,
                (SELECT COUNT(*) FROM gcode_event_ratings r
                  WHERE :attendeeId IS NOT NULL
                    AND r.rater_attendee_id = :attendeeId
                    AND r.performer_participant_id = p.id) AS already_rated,
                (SELECT ROUND(AVG(r.rating) * 10, 1) FROM gcode_event_ratings r
                  WHERE r.performer_participant_id = p.id) AS avg_rating,
                (SELECT COUNT(*) FROM gcode_event_ratings r
                  WHERE r.performer_participant_id = p.id) AS rating_count
           FROM gcode_event_live_state s
           LEFT JOIN gcode_event_participants p ON p.id = s.current_participant_id
          WHERE s.event_id = :eventId`,
        { eventId, attendeeId },
      );
    },

    async registration(id: number): Promise<RegistrationRow | null> {
      const db = await source();
      return db.queryOne<RegistrationRow>(
        "SELECT category, event_id FROM gcode_event_participants WHERE id = :id",
        { id },
      );
    },

    // ── organizer controls ─────────────────────────────────────────────

    async setPerformer(
      eventId: number,
      participantId: number,
      roundId: number | null,
    ): Promise<void> {
      const db = await source();
      await db.execute(
        `MERGE INTO gcode_event_live_state t
         USING (SELECT CAST(:eventId AS INTEGER) AS event_id) s
            ON (t.event_id = s.event_id)
         WHEN MATCHED THEN UPDATE SET
           current_participant_id = :participantId, round_id = :roundId,
           rating_started_on = NULL, updated_on = CURRENT_TIMESTAMP
         WHEN NOT MATCHED THEN
           INSERT (event_id, current_participant_id, round_id, updated_on)
           VALUES (:eventId, :participantId, :roundId, CURRENT_TIMESTAMP)`,
        { eventId, participantId, roundId },
      );
    },

    // First time on stage only; a repeat keeps the original time.
    async markPerformed(participantId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_event_participants
            SET performed_at = COALESCE(performed_at, CURRENT_TIMESTAMP)
          WHERE id = :participantId`,
        { participantId },
      );
    },

    async setIntermission(eventId: number, active: boolean): Promise<void> {
      const db = await source();
      await db.execute(
        `MERGE INTO gcode_event_live_state t
         USING (SELECT CAST(:eventId AS INTEGER) AS event_id) s
            ON (t.event_id = s.event_id)
         WHEN MATCHED THEN UPDATE SET
           is_intermission = :flag, updated_on = CURRENT_TIMESTAMP
         WHEN NOT MATCHED THEN
           INSERT (event_id, is_intermission, updated_on)
           VALUES (:eventId, :flag, CURRENT_TIMESTAMP)`,
        { eventId, flag: active ? "Y" : "N" },
      );
    },

    // False when nobody is on stage.
    async startRatingWindow(eventId: number): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE gcode_event_live_state
            SET rating_started_on = CURRENT_TIMESTAMP, updated_on = CURRENT_TIMESTAMP
          WHERE event_id = :eventId AND current_participant_id IS NOT NULL`,
        { eventId },
      );
      return updated > 0;
    },

    // ── ratings ────────────────────────────────────────────────────────

    // Who's on stage for the event, and whether the window is open now.
    async ratingWindow(
      eventId: number,
    ): Promise<{
      current_participant_id: number | null;
      round_id: number | null;
      is_open: number;
    } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT current_participant_id, round_id,
                CASE WHEN rating_started_on IS NOT NULL
                      AND CURRENT_TIMESTAMP <= rating_started_on
                                          + INTERVAL '${RATING_WINDOW_SECONDS}' SECOND
                     THEN 1 ELSE 0 END AS is_open
           FROM gcode_event_live_state WHERE event_id = :eventId`,
        { eventId },
      );
    },

    // Null when this attendee already rated this performer.
    async insertRating(input: {
      eventId: number;
      attendeeId: number;
      performerId: number;
      rating: number;
      roundId: number | null;
    }): Promise<Date | null> {
      const db = await source();
      try {
        const out = await db.call<{ createdOn: Date }>(
          `INSERT INTO gcode_event_ratings
             (event_id, rater_attendee_id, performer_participant_id, rating, round_id)
           VALUES (:eventId, :attendeeId, :performerId, :rating, :roundId)
           RETURNING created_on INTO :createdOn`,
          { ...input, createdOn: { out: "date" } },
        );
        return out.createdOn;
      } catch (err) {
        if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") return null;
        throw err;
      }
    },

    // Attendee registrations with an account: who gets a rating link.
    async ratingLinkRecipients(
      eventId: number,
    ): Promise<{ attendee_id: number; user_name: string | null; email: string }[]> {
      const db = await source();
      const { rows } = await db.query<{
        attendee_id: number;
        user_name: string | null;
        email: string;
      }>(
        `SELECT p.id AS attendee_id, p.user_name, u.email
           FROM gcode_event_participants p
           JOIN gcode_users u ON u.user_id = p.user_id
          WHERE p.event_id = :eventId AND p.category = 'ATTENDEE'`,
        { eventId },
      );
      return rows;
    },

    async eventTitle(eventId: number): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ title: string }>(
        "SELECT title FROM events WHERE id = :eventId",
        { eventId },
      );
      return row?.title ?? null;
    },

    async performed(
      eventId: number,
    ): Promise<{ participant_id: number; performed_at: Date }[]> {
      const db = await source();
      const { rows } = await db.query<{
        participant_id: number;
        performed_at: Date;
      }>(
        `SELECT id AS participant_id, performed_at
           FROM gcode_event_participants
          WHERE event_id = :eventId AND performed_at IS NOT NULL
          ORDER BY performed_at`,
        { eventId },
      );
      return rows;
    },

    async roundRatings(
      eventId: number,
      roundId: number,
    ): Promise<
      { participant_id: number; avg_rating: number; rating_count: number }[]
    > {
      const db = await source();
      const { rows } = await db.query<{
        participant_id: number;
        avg_rating: number;
        rating_count: number;
      }>(
        `SELECT performer_participant_id AS participant_id,
                ROUND(AVG(rating) * 10, 1) AS avg_rating,
                COUNT(*) AS rating_count
           FROM gcode_event_ratings
          WHERE event_id = :eventId AND round_id = :roundId
          GROUP BY performer_participant_id`,
        { eventId, roundId },
      );
      return rows;
    },

    // ── reactions ──────────────────────────────────────────────────────

    // True when this device sent a reaction within the last second.
    async reactedRecently(deviceToken: string): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne(
        `SELECT 1 AS found FROM gcode_event_reactions
          WHERE device_token = :deviceToken
            AND created_on > CURRENT_TIMESTAMP - INTERVAL '1' SECOND
          FETCH FIRST 1 ROW ONLY`,
        { deviceToken },
      );
      return row !== null;
    },

    async insertReaction(input: {
      eventId: number;
      performerId: number;
      emoji: string;
      deviceToken: string;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_reactions
           (event_id, performer_participant_id, device_token, emoji)
         VALUES (:eventId, :performerId, :deviceToken, :emoji)`,
        input,
      );
    },

    async reactionsSince(
      performerId: number,
      sinceId: number,
    ): Promise<{ id: number; emoji: string }[]> {
      const db = await source();
      const { rows } = await db.query<{ id: number; emoji: string }>(
        `SELECT id, emoji, created_on FROM gcode_event_reactions
          WHERE performer_participant_id = :performerId
            AND id > COALESCE(:sinceId, 0)
          ORDER BY id
          FETCH FIRST 200 ROWS ONLY`,
        { performerId, sinceId },
      );
      return rows;
    },
  };
}

export type LiveRepository = ReturnType<typeof createLiveRepository>;

export const liveRepository = createLiveRepository();
