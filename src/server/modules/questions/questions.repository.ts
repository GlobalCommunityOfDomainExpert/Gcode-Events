import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for registration questions and the advanced follow-up tree. The
// rules that used to live in GCODE_EVENTS_API.replace_questions and
// GCODE_EVENT_ADV_Q_API are in questions.service.ts; those procedures are no
// longer used by events. Nothing here commits: the event save and the
// answers save run these inside their own transaction.

export interface QuestionRow {
  id: number;
  prompt: string;
  question_type: string;
  is_required: number | null;
  applies_to: string | null;
  sort_order: number | null;
  [key: string]: unknown;
}

export interface QuestionOptionRow {
  id: number;
  question_id: number;
  option_label: string;
  sort_order: number | null;
  [key: string]: unknown;
}

export interface AdvancedSettingRow {
  setting_id: number;
  question_id: number;
  source_option_id: number | null;
  parent_adv_option_id: number | null;
  is_enabled: number | null;
  is_required: number | null;
  allow_other: number | null;
  [key: string]: unknown;
}

export interface AdvancedOptionRow {
  id: number;
  setting_id: number;
  question_id: number;
  source_option_id: number | null;
  option_label: string;
  sort_order: number | null;
  [key: string]: unknown;
}

export function createQuestionsRepository(source: DbSource = standalone) {
  return {
    async questions(eventId: number): Promise<QuestionRow[]> {
      const db = await source();
      const { rows } = await db.query<QuestionRow>(
        `SELECT id, prompt, question_type, is_required, applies_to, sort_order
           FROM gcode_event_questions WHERE event_id = :eventId
          ORDER BY sort_order NULLS LAST, id`,
        { eventId },
      );
      return rows;
    },

    async options(eventId: number): Promise<QuestionOptionRow[]> {
      const db = await source();
      const { rows } = await db.query<QuestionOptionRow>(
        `SELECT o.id, o.question_id, o.option_label, o.sort_order
           FROM gcode_event_question_options o
           JOIN gcode_event_questions q ON q.id = o.question_id
          WHERE q.event_id = :eventId
          ORDER BY o.question_id, o.sort_order NULLS LAST, o.id`,
        { eventId },
      );
      return rows;
    },

    // Deletes every question of the event; options and submitted answers go
    // with them (ON DELETE CASCADE).
    async deleteQuestions(eventId: number): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM gcode_event_questions WHERE event_id = :eventId", {
        eventId,
      });
    },

    async insertQuestion(
      eventId: number,
      q: {
        prompt: string;
        questionType: string;
        isRequired: number;
        appliesTo: string;
        sortOrder: number;
      },
    ): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_questions
           (event_id, prompt, question_type, is_required, applies_to, sort_order)
         VALUES (:eventId, :prompt, :questionType, :isRequired, :appliesTo, :sortOrder)
         RETURNING id INTO :id`,
        { ...q, eventId, id: { out: "number" } },
      );
      return out.id;
    },

    async insertOption(
      questionId: number,
      o: { label: string; sortOrder: number | null },
    ): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_question_options (question_id, option_label, sort_order)
         VALUES (:questionId, :label, :sortOrder)`,
        { questionId, ...o },
      );
    },

    async advancedEnabled(eventId: number): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne<{ advanced_enabled: number | null }>(
        "SELECT advanced_enabled FROM gcode_event_adv_q_settings WHERE event_id = :eventId",
        { eventId },
      );
      return Number(row?.advanced_enabled ?? 0) === 1;
    },

    async setAdvancedEnabled(eventId: number, enabled: boolean): Promise<void> {
      const db = await source();
      await db.execute(
        `MERGE INTO gcode_event_adv_q_settings d
         USING (SELECT CAST(:eventId AS INTEGER) AS event_id) s ON (d.event_id = s.event_id)
         WHEN MATCHED THEN UPDATE SET advanced_enabled = :enabled
         WHEN NOT MATCHED THEN INSERT (event_id, advanced_enabled)
                               VALUES (:eventId, :enabled)`,
        { eventId, enabled: enabled ? 1 : 0 },
      );
    },

    async eventExists(eventId: number): Promise<boolean> {
      const db = await source();
      return (
        (await db.queryOne("SELECT 1 AS found FROM events WHERE id = :eventId", {
          eventId,
        })) !== null
      );
    },

    // Every follow-up of the event off, every choice inactive: a save then
    // switches back on only what it's given (rows are kept, so submitted
    // answers still resolve).
    async resetAdvanced(eventId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `UPDATE gcode_event_adv_option_settings
            SET is_enabled = 0, is_required = 0, allow_other = 0
          WHERE event_id = :eventId`,
        { eventId },
      );
      await db.execute(
        `UPDATE gcode_event_adv_options o SET is_active = 0
          WHERE EXISTS (SELECT 1 FROM gcode_event_adv_option_settings s
                         WHERE s.id = o.setting_id AND s.event_id = :eventId)`,
        { eventId },
      );
    },

    // True when the option is a choice of one of the event's CHECKBOX
    // questions.
    async isCheckboxChoice(
      eventId: number,
      questionId: number,
      optionId: number,
    ): Promise<boolean> {
      const db = await source();
      const row = await db.queryOne(
        `SELECT 1 AS found
           FROM gcode_event_questions q
           JOIN gcode_event_question_options o ON o.question_id = q.id
          WHERE q.id = :questionId AND q.event_id = :eventId
            AND q.question_type = 'CHECKBOX' AND o.id = :optionId`,
        { eventId, questionId, optionId },
      );
      return row !== null;
    },

    // Creates or updates the follow-up setting at one level of the tree and
    // returns its id. A top level has no parent choice.
    async upsertSetting(s: {
      eventId: number;
      questionId: number;
      sourceOptionId: number;
      parentOptionId: number | null;
      enabled: number;
      required: number;
      allowOther: number;
    }): Promise<number> {
      const db = await source();
      const found = await db.queryOne<{ id: number }>(
        `SELECT id FROM gcode_event_adv_option_settings
          WHERE event_id = :eventId AND question_id = :questionId
            AND source_option_id = :sourceOptionId
            AND COALESCE(parent_adv_option_id, 0) = COALESCE(:parentOptionId, 0)`,
        {
          eventId: s.eventId,
          questionId: s.questionId,
          sourceOptionId: s.sourceOptionId,
          parentOptionId: s.parentOptionId,
        },
      );
      if (found) {
        await db.execute(
          `UPDATE gcode_event_adv_option_settings
              SET is_enabled = :enabled, is_required = :required, allow_other = :allowOther
            WHERE id = :id`,
          { id: found.id, enabled: s.enabled, required: s.required, allowOther: s.allowOther },
        );
        return Number(found.id);
      }
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_adv_option_settings
           (event_id, question_id, source_option_id, parent_adv_option_id,
            is_enabled, is_required, allow_other)
         VALUES (:eventId, :questionId, :sourceOptionId, :parentOptionId,
                 :enabled, :required, :allowOther)
         RETURNING id INTO :id`,
        { ...s, id: { out: "number" } },
      );
      return out.id;
    },

    async insertAdvancedOption(
      settingId: number,
      o: { label: string; sortOrder: number },
    ): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_adv_options (setting_id, option_label, sort_order, is_active)
         VALUES (:settingId, :label, :sortOrder, 1)
         RETURNING id INTO :id`,
        { settingId, ...o, id: { out: "number" } },
      );
      return out.id;
    },

    // False when the choice isn't under this setting.
    async updateAdvancedOption(
      settingId: number,
      id: number,
      o: { label: string; sortOrder: number },
    ): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE gcode_event_adv_options
            SET option_label = :label, sort_order = :sortOrder, is_active = 1
          WHERE id = :id AND setting_id = :settingId`,
        { settingId, id, ...o },
      );
      return updated > 0;
    },

    // ── answers to the follow-ups ──────────────────────────────────────

    async participantEventId(participantId: number): Promise<number | null> {
      const db = await source();
      const row = await db.queryOne<{ event_id: number }>(
        "SELECT event_id FROM gcode_event_participants WHERE id = :participantId",
        { participantId },
      );
      return row?.event_id ?? null;
    },

    // The base choices the participant ticked (question, option).
    async chosenOptions(
      participantId: number,
    ): Promise<{ question_id: number; option_id: number }[]> {
      const db = await source();
      const { rows } = await db.query<{ question_id: number; option_id: number }>(
        `SELECT question_id, option_id FROM participant_question_answers
          WHERE participant_id = :participantId AND option_id IS NOT NULL`,
        { participantId },
      );
      return rows;
    },

    async deleteAdvancedAnswers(participantId: number): Promise<void> {
      const db = await source();
      await db.execute(
        "DELETE FROM gcode_event_adv_answers WHERE participant_id = :participantId",
        { participantId },
      );
    },

    async insertAdvancedAnswer(a: {
      participantId: number;
      settingId: number;
      questionId: number;
      sourceOptionId: number | null;
      parentOptionId: number | null;
      advancedOptionId: number | null;
      isOther: number;
      answerText: string | null;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_adv_answers
           (participant_id, setting_id, question_id, source_option_id,
            parent_adv_option_id, adv_option_id, is_other, answer_text)
         VALUES (:participantId, :settingId, :questionId, :sourceOptionId,
                 :parentOptionId, :advancedOptionId, :isOther, :answerText)`,
        a,
      );
    },

    async advancedSettings(eventId: number): Promise<AdvancedSettingRow[]> {
      const db = await source();
      const { rows } = await db.query<AdvancedSettingRow>(
        `SELECT id AS setting_id, question_id, source_option_id, parent_adv_option_id,
                is_enabled, is_required, allow_other
           FROM gcode_event_adv_option_settings WHERE event_id = :eventId
          ORDER BY question_id, source_option_id, parent_adv_option_id`,
        { eventId },
      );
      return rows;
    },

    async advancedOptions(eventId: number): Promise<AdvancedOptionRow[]> {
      const db = await source();
      const { rows } = await db.query<AdvancedOptionRow>(
        `SELECT o.id, o.setting_id, s.question_id, s.source_option_id,
                o.option_label, o.sort_order
           FROM gcode_event_adv_options o
           JOIN gcode_event_adv_option_settings s ON s.id = o.setting_id
          WHERE s.event_id = :eventId AND o.is_active = 1
          ORDER BY s.question_id, s.source_option_id, o.sort_order, o.id`,
        { eventId },
      );
      return rows;
    },
  };
}

export type QuestionsRepository = ReturnType<typeof createQuestionsRepository>;
