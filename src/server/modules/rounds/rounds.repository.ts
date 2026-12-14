import "server-only";
import type { DatabaseDriver } from "@/infrastructure/database";
import { tzStampSql } from "@/server/db/dialect";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for rounds, rubrics, decisions and scores. The rules that used
// to live in GCODE_ROUNDS_API are in rounds.service.ts; the package is no
// longer used by events. Nothing here commits itself: standalone calls
// autocommit, and the replace steps join the event save's transaction.

export type RoundRow = {
  id: number;
  event_id: number;
  sort_order: number;
  name: string;
  description: string | null;
  mode: string;
  start_time: Date | null;
  end_time: Date | null;
  judge_weight: number;
  audience_weight: number;
  judge_scoring_enabled: string | null;
  audience_scoring_enabled: string | null;
  // JSON array: text from Oracle (JSON_ARRAYAGG … RETURNING CLOB), already
  // parsed from Postgres (json).
  rubric: string | unknown[] | null;
};

export type DecisionRow = {
  id: number;
  round_id: number;
  participant_id: number;
  status: string;
  decided_by: string | null;
  decided_on: Date;
};

export type ScoreRow = {
  id: number;
  round_id: number;
  participant_id: number;
  criterion_id: number;
  score: number;
  scored_by: string | null;
  scored_on: Date;
};

export interface RoundWrite {
  sortOrder: number;
  name: string;
  description: string | null;
  mode: string;
  shortlistCount: number | null;
  // "yyyy-mm-ddThh:mi:ss±hh:mi"; the offset is stored with the time.
  startTime: string | null;
  endTime: string | null;
  judgeWeight: number | null;
  audienceWeight: number | null;
  judgeScoringEnabled: "Y" | "N";
  audienceScoringEnabled: "Y" | "N";
}

export interface CriterionWrite {
  sortOrder: number;
  label: string;
  maxScore: number;
}


const roundValues = (driver: DatabaseDriver) => ({
  sortOrder: ":sortOrder",
  name: ":name",
  description: ":description",
  mode: ":roundMode",
  shortlistCount: ":shortlistCount",
  startTime: tzStampSql(driver, "startTime"),
  endTime: tzStampSql(driver, "endTime"),
  judgeWeight: ":judgeWeight",
  audienceWeight: ":audienceWeight",
  judgeScoringEnabled: ":judgeScoringEnabled",
  audienceScoringEnabled: ":audienceScoringEnabled",
});

// MODE is a reserved word in Oracle: it can be neither an unquoted alias
// nor, safely, a bind name.
const roundBinds = ({ mode, ...r }: RoundWrite) => ({ ...r, roundMode: mode });

// Binds for an IN-list of ids: ":k0, :k1, …" plus their values. An empty
// list becomes "NULL", which matches nothing.
function idList(ids: number[]) {
  if (ids.length === 0) return { sql: "NULL", binds: {} };
  const binds = Object.fromEntries(ids.map((id, i) => [`k${i}`, id]));
  return { sql: ids.map((_, i) => `:k${i}`).join(", "), binds };
}

export function createRoundsRepository(source: DbSource = standalone) {
  return {
    async listRounds(eventId: number): Promise<RoundRow[]> {
      const db = await source();
      // Oracle caps VARCHAR2 JSON at 4000 bytes, so it asks for a CLOB.
      const clob = db.driver === "oracle";
      const { rows } = await db.query<RoundRow>(
        `SELECT r.id, r.event_id, r.sort_order, r.name, r.description,
                r.round_mode AS "MODE", r.start_time, r.end_time,
                COALESCE(r.judge_weight, 70) AS judge_weight,
                COALESCE(r.audience_weight, 30) AS audience_weight,
                r.judge_scoring_enabled, r.audience_scoring_enabled,
                COALESCE(
                  (SELECT JSON_ARRAYAGG(
                            JSON_OBJECT(
                              'id' VALUE ru.id, 'round_id' VALUE ru.round_id,
                              'sort_order' VALUE ru.sort_order,
                              'label' VALUE ru.label,
                              'max_score' VALUE ru.max_score)
                            ORDER BY ru.sort_order${clob ? " RETURNING CLOB" : ""})
                     FROM gcode_event_round_rubrics ru
                    WHERE ru.round_id = r.id),
                  ${clob ? "TO_CLOB('[]')" : "'[]'"}) AS rubric
           FROM gcode_event_rounds r
          WHERE r.event_id = :eventId
          ORDER BY r.sort_order, r.id`,
        { eventId },
      );
      return rows.map((r) => ({ ...r, id: Number(r.id) }));
    },

    // ── replace (full list from the editor) ────────────────────────────

    // False when the id isn't one of this event's rounds.
    async updateRound(eventId: number, id: number, r: RoundWrite): Promise<boolean> {
      const db = await source();
      const set = Object.entries(roundValues(db.driver))
        .map(([key, value]) => `${COLUMN[key as keyof RoundWrite]} = ${value}`)
        .join(", ");
      const updated = await db.execute(
        `UPDATE gcode_event_rounds SET ${set}, updated_on = CURRENT_TIMESTAMP
          WHERE id = :id AND event_id = :eventId`,
        { ...roundBinds(r), id, eventId },
      );
      return updated > 0;
    },

    async insertRound(eventId: number, r: RoundWrite): Promise<number> {
      const db = await source();
      const values = roundValues(db.driver);
      const keys = Object.keys(values) as (keyof RoundWrite)[];
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_rounds
           (event_id, ${keys.map((k) => COLUMN[k]).join(", ")})
         VALUES (:eventId, ${keys.map((k) => values[k]).join(", ")})
         RETURNING id INTO :id`,
        { ...roundBinds(r), eventId, id: { out: "number" } },
      );
      return out.id;
    },

    async updateCriterion(
      roundId: number,
      id: number,
      c: CriterionWrite,
    ): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE gcode_event_round_rubrics
            SET sort_order = :sortOrder, label = :label, max_score = :maxScore
          WHERE id = :id AND round_id = :roundId`,
        { ...c, id, roundId },
      );
      return updated > 0;
    },

    async insertCriterion(roundId: number, c: CriterionWrite): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_round_rubrics (round_id, sort_order, label, max_score)
         VALUES (:roundId, :sortOrder, :label, :maxScore)
         RETURNING id INTO :id`,
        { ...c, roundId, id: { out: "number" } },
      );
      return out.id;
    },

    // Criteria of the round not in `keep`, unless someone already scored
    // against them.
    async deleteCriteriaExcept(roundId: number, keep: number[]): Promise<void> {
      const db = await source();
      const list = idList(keep);
      await db.execute(
        `DELETE FROM gcode_event_round_rubrics ru
          WHERE ru.round_id = :roundId
            AND ru.id NOT IN (${list.sql})
            AND NOT EXISTS (
              SELECT 1 FROM gcode_event_round_scores s WHERE s.criterion_id = ru.id)`,
        { roundId, ...list.binds },
      );
    },

    // Rounds of the event not in `keep`, unless they have history (scores,
    // decisions, audience ratings or live-room state).
    async deleteRoundsExcept(eventId: number, keep: number[]): Promise<void> {
      const db = await source();
      const list = idList(keep);
      await db.execute(
        `DELETE FROM gcode_event_rounds r
          WHERE r.event_id = :eventId
            AND r.id NOT IN (${list.sql})
            AND NOT EXISTS (SELECT 1 FROM gcode_event_round_scores s WHERE s.round_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM gcode_event_round_decisions d WHERE d.round_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM gcode_event_ratings rt WHERE rt.round_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM gcode_event_live_state ls WHERE ls.round_id = r.id)`,
        { eventId, ...list.binds },
      );
    },

    // ── decisions and scores (append-only histories) ───────────────────

    async listDecisions(
      eventId: number,
      roundId: number | null,
    ): Promise<DecisionRow[]> {
      const db = await source();
      const { rows } = await db.query<DecisionRow>(
        `SELECT d.id, d.round_id, d.participant_id, d.status,
                d.decided_by, d.decided_on, d.created_on
           FROM gcode_event_round_decisions d
           JOIN gcode_event_rounds r ON r.id = d.round_id
          WHERE r.event_id = :eventId
            AND (:roundId IS NULL OR d.round_id = :roundId)
          ORDER BY d.decided_on`,
        { eventId, roundId },
      );
      return rows;
    },

    async insertDecision(input: {
      roundId: number;
      participantId: number;
      status: string;
      decidedBy: string;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_round_decisions
           (round_id, participant_id, status, decided_by)
         VALUES (:roundId, :participantId, :status, :decidedBy)`,
        input,
      );
    },

    // Who a shortlist email goes to; email is null for a registration with
    // no account behind it.
    async shortlistRecipient(
      participantId: number,
    ): Promise<{ email: string | null; full_name: string | null } | null> {
      const db = await source();
      return db.queryOne(
        `SELECT u.email, p.user_name AS full_name
           FROM gcode_event_participants p
           LEFT JOIN gcode_users u ON u.user_id = p.user_id
          WHERE p.id = :participantId`,
        { participantId },
      );
    },

    async eventTitle(eventId: number): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ title: string }>(
        "SELECT title FROM events WHERE id = :eventId",
        { eventId },
      );
      return row?.title ?? null;
    },

    async listScores(
      eventId: number,
      roundId: number | null,
    ): Promise<ScoreRow[]> {
      const db = await source();
      const { rows } = await db.query<ScoreRow>(
        `SELECT s.id, s.round_id, s.participant_id, s.criterion_id, s.score,
                s.scored_by, s.scored_on, s.created_on
           FROM gcode_event_round_scores s
           JOIN gcode_event_rounds r ON r.id = s.round_id
          WHERE r.event_id = :eventId
            AND (:roundId IS NULL OR s.round_id = :roundId)
          ORDER BY s.scored_on`,
        { eventId, roundId },
      );
      return rows;
    },

    async submitScore(input: {
      roundId: number;
      criterionId: number;
      participantId: number;
      score: number;
      scoredBy: string;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_round_scores
           (round_id, criterion_id, participant_id, score, scored_by)
         VALUES (:roundId, :criterionId, :participantId, :score, :scoredBy)`,
        input,
      );
    },
  };
}

const COLUMN: Record<keyof RoundWrite, string> = {
  sortOrder: "sort_order",
  name: "name",
  description: "description",
  mode: "round_mode",
  shortlistCount: "shortlist_count",
  startTime: "start_time",
  endTime: "end_time",
  judgeWeight: "judge_weight",
  audienceWeight: "audience_weight",
  judgeScoringEnabled: "judge_scoring_enabled",
  audienceScoringEnabled: "audience_scoring_enabled",
};

export type RoundsRepository = ReturnType<typeof createRoundsRepository>;

export const roundsRepository = createRoundsRepository();
