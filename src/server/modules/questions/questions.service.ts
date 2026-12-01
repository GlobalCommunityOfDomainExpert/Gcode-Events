import "server-only";
import type {
  AdvancedConfigNode,
  AdvancedConfigRoot,
  QuestionPayloadItem,
} from "@/lib/event-draft/payloads";
import { AppError } from "@/server/http/errors";
import {
  toAdvancedOption,
  toAdvancedSetting,
  toEventQuestions,
} from "./questions.mapper";
import {
  createQuestionsRepository,
  type QuestionsRepository,
} from "./questions.repository";
import type { EventQuestion, EventQuestions } from "./questions.schemas";

const questionsRepository = createQuestionsRepository();

// Each function below takes the repository so it runs inside the caller's
// transaction (the event save, the answers save).

/** Ported from GCODE_EVENTS_API.replace_questions: delete all, re-insert. */
export async function replaceQuestions(
  repo: QuestionsRepository,
  eventId: number,
  items: QuestionPayloadItem[],
): Promise<void> {
  await repo.deleteQuestions(eventId);
  for (const q of items) {
    const questionId = await repo.insertQuestion(eventId, {
      prompt: q.prompt,
      questionType: q.questionType,
      isRequired: q.isRequired ?? 0,
      appliesTo: q.appliesTo ?? "PARTICIPANT",
      sortOrder: q.sortOrder ?? 0,
    });
    for (const o of q.options ?? [])
      await repo.insertOption(questionId, { label: o.label, sortOrder: o.sortOrder ?? null });
  }
}

/** Ported from GCODE_EVENT_ADV_Q_API.set_enabled. */
export async function setAdvancedEnabled(
  repo: QuestionsRepository,
  eventId: number,
  enabled: boolean,
): Promise<void> {
  if (!(await repo.eventExists(eventId))) throw AppError.badRequest("Event not found");
  await repo.setAdvancedEnabled(eventId, enabled);
}

const bit = (value: boolean | undefined) => (value ? 1 : 0);

async function assertAdvancedEnabled(repo: QuestionsRepository, eventId: number) {
  if (!(await repo.advancedEnabled(eventId)))
    throw AppError.badRequest("Advanced questions are not enabled for this event");
}

/**
 * Ported from GCODE_EVENT_ADV_Q_API.save_configuration. Switches every
 * follow-up off, then back on level by level from the tree; choices with an
 * id are updated (they must belong to the same parent), the rest inserted.
 * Nothing is deleted, so earlier answers still resolve.
 */
export async function saveAdvancedConfiguration(
  repo: QuestionsRepository,
  eventId: number,
  roots: AdvancedConfigRoot[],
): Promise<void> {
  await assertAdvancedEnabled(repo, eventId);
  await repo.resetAdvanced(eventId);

  async function saveLevel(
    questionId: number,
    sourceOptionId: number,
    parentOptionId: number | null,
    flags: { enabled: number; required: number; allowOther: number },
    options: AdvancedConfigNode[] | undefined,
  ): Promise<void> {
    const settingId = await repo.upsertSetting({
      eventId,
      questionId,
      sourceOptionId,
      parentOptionId,
      ...flags,
    });
    if (flags.enabled === 1 && !options?.length)
      throw AppError.badRequest("Add at least one choice to an enabled follow-up");
    for (const [i, node] of (options ?? []).entries()) {
      const label = node.label?.trim();
      if (!label) throw AppError.badRequest("Follow-up choice label is required");
      const write = { label, sortOrder: node.sortOrder ?? i };
      let optionId: number;
      if (node.id === null || node.id === undefined) {
        optionId = await repo.insertAdvancedOption(settingId, write);
      } else {
        if (!(await repo.updateAdvancedOption(settingId, node.id, write)))
          throw AppError.badRequest("Follow-up choice does not belong to this parent");
        optionId = node.id;
      }
      await saveLevel(
        questionId,
        sourceOptionId,
        optionId,
        { enabled: bit(node.enabled), required: bit(node.required), allowOther: 0 },
        node.options,
      );
    }
  }

  for (const root of roots) {
    if (
      root.questionId === null ||
      root.sourceOptionId === null ||
      !(await repo.isCheckboxChoice(eventId, root.questionId, root.sourceOptionId))
    )
      throw AppError.badRequest("Checkbox choice was not found for this event");
    await saveLevel(
      root.questionId,
      root.sourceOptionId,
      null,
      {
        enabled: bit(root.enabled),
        required: bit(root.required),
        allowOther: bit(root.allowOther),
      },
      root.options,
    );
  }
}

export interface AdvancedAnswerInput {
  questionId: number;
  settingId: number;
  sourceOptionId?: number;
  parentAdvancedOptionId?: number;
  advancedOptionId?: number;
  isOther: boolean;
  answerText?: string;
}

const OTHER_LABEL = /^(other|others|other \(please specify\))$/i;

/**
 * Ported from GCODE_EVENT_ADV_Q_API.save_answers. Run it after the base
 * answers are saved, in the same transaction: it checks follow-up answers
 * against the base choices the participant ticked. Replaces the
 * participant's follow-up answers in full.
 */
export async function saveAdvancedAnswers(
  repo: QuestionsRepository,
  participantId: number,
  items: AdvancedAnswerInput[],
): Promise<void> {
  const eventId = await repo.participantEventId(participantId);
  if (eventId === null) throw AppError.notFound("Registration");
  await assertAdvancedEnabled(repo, eventId);

  const [settings, advancedOptions, questions, options, chosen] = await Promise.all([
    repo.advancedSettings(eventId),
    repo.advancedOptions(eventId),
    repo.questions(eventId),
    repo.options(eventId),
    repo.chosenOptions(participantId),
  ]);
  const settingById = new Map(settings.map((s) => [Number(s.setting_id), s]));
  const settingOfOption = new Map(advancedOptions.map((o) => [Number(o.id), Number(o.setting_id)]));
  const typeOf = new Map(questions.map((q) => [Number(q.id), q.question_type]));
  const optionById = new Map(options.map((o) => [Number(o.id), o]));
  const ticked = new Set(chosen.map((c) => `${c.question_id}:${c.option_id}`));
  const answered = (q: number, o: number | null) => o !== null && ticked.has(`${q}:${o}`);
  const isOtherChoice = (q: number, o: number | null) => {
    const option = o === null ? undefined : optionById.get(o);
    return !!option && Number(option.question_id) === q && OTHER_LABEL.test(option.option_label.trim());
  };
  // Follow-up choices picked in this submission (parents of deeper levels).
  const picked = new Set(
    items.filter((a) => !a.isOther && a.advancedOptionId).map((a) => a.advancedOptionId),
  );

  for (const a of items) {
    const s = settingById.get(a.settingId);
    const valid =
      !!s &&
      Number(s.question_id) === a.questionId &&
      a.sourceOptionId !== undefined &&
      s.source_option_id === a.sourceOptionId &&
      (a.isOther
        ? s.parent_adv_option_id === null &&
          a.parentAdvancedOptionId === undefined &&
          a.advancedOptionId === undefined &&
          !!a.answerText?.trim() &&
          s.allow_other === 1 &&
          typeOf.get(a.questionId) === "CHECKBOX" &&
          isOtherChoice(a.questionId, a.sourceOptionId) &&
          answered(a.questionId, a.sourceOptionId)
        : s.is_enabled === 1 &&
          (a.parentAdvancedOptionId ?? 0) === (s.parent_adv_option_id ?? 0) &&
          a.advancedOptionId !== undefined &&
          settingOfOption.get(a.advancedOptionId) === Number(s.setting_id) &&
          (s.parent_adv_option_id === null
            ? answered(a.questionId, a.sourceOptionId)
            : picked.has(s.parent_adv_option_id)));
    if (!valid) throw AppError.badRequest("Invalid advanced answer");
  }

  // A required follow-up that's showing (its choice is ticked or picked)
  // needs a pick of its own.
  for (const s of settings) {
    if (s.is_enabled !== 1 || s.is_required !== 1) continue;
    if (!answered(Number(s.question_id), s.source_option_id)) continue;
    if (s.parent_adv_option_id !== null && !picked.has(s.parent_adv_option_id)) continue;
    const hasPick = items.some(
      (a) => a.settingId === Number(s.setting_id) && a.advancedOptionId !== undefined && !a.isOther,
    );
    if (!hasPick)
      throw AppError.badRequest("Please choose an answer for each required follow-up");
  }

  // A ticked "Other" choice that allows text needs the text.
  for (const s of settings) {
    if (s.allow_other !== 1) continue;
    const q = Number(s.question_id);
    if (!isOtherChoice(q, s.source_option_id) || !answered(q, s.source_option_id)) continue;
    const hasText = items.some(
      (a) =>
        a.questionId === q &&
        a.sourceOptionId === s.source_option_id &&
        a.isOther &&
        !!a.answerText?.trim(),
    );
    if (!hasText) throw AppError.badRequest("Please specify the selected Other answer");
  }

  await repo.deleteAdvancedAnswers(participantId);
  for (const a of items) {
    const s = settingById.get(a.settingId)!;
    await repo.insertAdvancedAnswer({
      participantId,
      settingId: Number(s.setting_id),
      questionId: Number(s.question_id),
      sourceOptionId: s.source_option_id,
      parentOptionId: s.parent_adv_option_id,
      advancedOptionId: a.advancedOptionId ?? null,
      isOther: a.isOther ? 1 : 0,
      answerText: a.answerText ?? null,
    });
  }
}

// `repo` lets a caller read inside its own transaction (e.g. the event save
// reading back freshly replaced question ids).
export async function listQuestions(
  eventId: number,
  repo: QuestionsRepository = questionsRepository,
): Promise<EventQuestion[]> {
  const [questions, options] = await Promise.all([
    repo.questions(eventId),
    repo.options(eventId),
  ]);
  return toEventQuestions(questions, options);
}

export const questionsService = {
  async forEvent(eventId: number): Promise<EventQuestions> {
    const [questions, enabled] = await Promise.all([
      listQuestions(eventId),
      questionsRepository.advancedEnabled(eventId),
    ]);
    // The follow-up tree only matters when the feature is switched on.
    const [settings, options] = enabled
      ? await Promise.all([
          questionsRepository.advancedSettings(eventId),
          questionsRepository.advancedOptions(eventId),
        ])
      : [[], []];
    return {
      questions,
      advanced: {
        enabled,
        settings: settings.map(toAdvancedSetting),
        options: options.map(toAdvancedOption),
      },
    };
  },
};
