import "server-only";
import { getMailer } from "@/infrastructure/email";
import type { SessionUser } from "@/server/auth/session";
import { roundShortlistEmail } from "@/server/email/round-shortlist";
import { toTzStamp } from "@/server/db/timestamps";
import { transaction, within } from "@/server/db/transaction";
import { AppError } from "@/server/http/errors";
import { eventsRepository } from "@/server/modules/events/events.repository";
import { assertEventStaff } from "@/server/modules/panelists/panelists.service";
import { participantsRepository } from "@/server/modules/participants/participants.repository";
import {
  createRoundsRepository,
  roundsRepository as repo,
  type DecisionRow,
  type RoundRow,
  type RoundsRepository,
  type RoundWrite,
  type ScoreRow,
} from "./rounds.repository";
import type {
  DecideRoundBody,
  DecisionStatus,
  EventRound,
  ReplaceRoundsBody,
  RoundCriterion,
  RoundDecision,
  RoundScore,
  ScoreRoundBody,
} from "./rounds.schemas";

function parseRubric(json: string | unknown[] | null): RoundCriterion[] {
  if (!json) return [];
  try {
    const items = (typeof json === "string" ? JSON.parse(json) : json) as {
      id: number;
      round_id: number;
      sort_order: number;
      label: string;
      max_score: number;
    }[];
    return items.map((c) => ({
      id: c.id,
      roundId: c.round_id,
      sortOrder: c.sort_order,
      label: c.label,
      maxScore: c.max_score,
    }));
  } catch {
    return [];
  }
}

export function toEventRound(row: RoundRow): EventRound {
  return {
    id: row.id,
    eventId: row.event_id,
    sortOrder: row.sort_order,
    name: row.name,
    description: row.description,
    mode: row.mode === "OFFLINE" ? "OFFLINE" : "ONLINE",
    rubric: parseRubric(row.rubric),
    shortlistCount: null,
    startTime: row.start_time?.toISOString() ?? null,
    endTime: row.end_time?.toISOString() ?? null,
    judgeWeight: row.judge_weight,
    audienceWeight: row.audience_weight,
    judgeScoringEnabled: row.judge_scoring_enabled === "Y",
    audienceScoringEnabled: row.audience_scoring_enabled === "Y",
  };
}

function toDecision(row: DecisionRow): RoundDecision {
  return {
    id: row.id,
    roundId: row.round_id,
    participantId: row.participant_id,
    status: row.status as DecisionStatus,
    decidedBy: row.decided_by,
    decidedOn: row.decided_on.toISOString(),
  };
}

function toScore(row: ScoreRow): RoundScore {
  return {
    id: row.id,
    roundId: row.round_id,
    participantId: row.participant_id,
    criterionId: row.criterion_id,
    score: row.score,
    scoredBy: row.scored_by,
    scoredOn: row.scored_on.toISOString(),
  };
}

// Round times keep their offset, as GCODE_ROUNDS_API's JSON_TABLE did.
export function toRoundTime(iso: string | null): string | null {
  try {
    return toTzStamp(iso);
  } catch {
    throw AppError.badRequest(`Invalid round time: ${iso}`);
  }
}

/**
 * Ported from GCODE_ROUNDS_API.replace_rounds: the editor's whole list.
 * Rounds and criteria with an id (of this event / round) are updated in
 * place, the rest inserted; ones left out are deleted unless they already
 * have history. Pass a repository bound to the caller's transaction (the
 * event save) or the standalone one.
 */
export async function replaceRounds(
  rounds: RoundsRepository,
  eventId: number,
  items: ReplaceRoundsBody,
): Promise<void> {
  const keptRounds: number[] = [];
  for (const item of items) {
    const write: RoundWrite = {
      sortOrder: item.sortOrder,
      name: item.name,
      description: item.description || null,
      mode: item.mode,
      shortlistCount: item.shortlistCount,
      startTime: toRoundTime(item.startTime),
      endTime: toRoundTime(item.endTime),
      judgeWeight: item.judgeWeight,
      audienceWeight: item.audienceWeight,
      judgeScoringEnabled: item.judgeScoringEnabled ?? "N",
      audienceScoringEnabled: item.audienceScoringEnabled ?? "N",
    };
    const roundId =
      item.id !== null && (await rounds.updateRound(eventId, item.id, write))
        ? item.id
        : await rounds.insertRound(eventId, write);
    keptRounds.push(roundId);

    const keptCriteria: number[] = [];
    for (const [index, c] of item.rubric.entries()) {
      // 1-based, as the package's FOR ORDINALITY numbered them.
      const criterion = { sortOrder: index + 1, label: c.label, maxScore: c.maxScore };
      const criterionId =
        c.id !== null && (await rounds.updateCriterion(roundId, c.id, criterion))
          ? c.id
          : await rounds.insertCriterion(roundId, criterion);
      keptCriteria.push(criterionId);
    }
    await rounds.deleteCriteriaExcept(roundId, keptCriteria);
  }
  await rounds.deleteRoundsExcept(eventId, keptRounds);
}

async function assertEventExists(eventId: number) {
  if (!(await eventsRepository.exists(eventId)))
    throw AppError.notFound("Event");
}

// The package checks none of this: the participant, the round and (for a
// score) the criterion must all belong to the same event.
async function loadContext(participantId: number, roundId: number) {
  const participant = await participantsRepository.getById(participantId);
  if (!participant) throw AppError.notFound("Registration");
  const round = (await repo.listRounds(participant.event_id)).find(
    (r) => r.id === roundId,
  );
  if (!round) throw AppError.badRequest("That round isn't part of this event.");
  return { participant, round: toEventRound(round) };
}

// Best effort: the decision stands even if the mail can't go out. (In the
// package a failed send rolled the decision back.)
async function sendShortlistEmail(
  eventId: number,
  participantId: number,
  roundName: string,
) {
  try {
    const [to, eventTitle] = await Promise.all([
      repo.shortlistRecipient(participantId),
      repo.eventTitle(eventId),
    ]);
    if (!to?.email || eventTitle === null) return;
    const mailer = await getMailer();
    await mailer.send(
      roundShortlistEmail({
        to: to.email,
        fullName: to.full_name,
        eventId,
        eventTitle,
        roundName,
      }),
    );
  } catch (err) {
    console.error("[rounds] shortlist email failed", participantId, err);
  }
}

export const roundsService = {
  async list(eventId: number) {
    return (await repo.listRounds(eventId)).map(toEventRound);
  },

  async replace(eventId: number, body: ReplaceRoundsBody) {
    await assertEventExists(eventId);
    await transaction((tx) =>
      replaceRounds(createRoundsRepository(within(tx)), eventId, body),
    );
    return this.list(eventId);
  },

  async decisions(eventId: number, roundId: number | null, user: SessionUser) {
    await assertEventStaff(eventId, user);
    return (await repo.listDecisions(eventId, roundId)).map(toDecision);
  },

  // Organizer only (admin route). Shortlisting emails the participant
  // unless notify is false.
  async decide(
    participantId: number,
    body: DecideRoundBody,
    user: SessionUser,
  ) {
    const { participant, round } = await loadContext(
      participantId,
      body.roundId,
    );
    if (participant.category !== "PARTICIPANT") {
      throw AppError.badRequest(
        "Only Participant-category entries go through rounds.",
      );
    }
    await repo.insertDecision({
      roundId: body.roundId,
      participantId,
      status: body.status,
      decidedBy: user.userId,
    });
    if (body.status === "SHORTLISTED" && body.notify)
      await sendShortlistEmail(participant.event_id, participantId, round.name);
  },

  async scores(eventId: number, roundId: number | null, user: SessionUser) {
    await assertEventStaff(eventId, user);
    return (await repo.listScores(eventId, roundId)).map(toScore);
  },

  // Organizers and the event's accepted panelists.
  async score(participantId: number, body: ScoreRoundBody, user: SessionUser) {
    const { participant, round } = await loadContext(
      participantId,
      body.roundId,
    );
    await assertEventStaff(participant.event_id, user);
    if (participant.category !== "PARTICIPANT") {
      throw AppError.badRequest(
        "Only Participant-category entries can be scored.",
      );
    }
    const criterion = round.rubric.find((c) => c.id === body.criterionId);
    if (!criterion) {
      throw AppError.badRequest("That criterion isn't part of this round.");
    }
    if (body.score > criterion.maxScore) {
      throw AppError.badRequest(
        `${criterion.label} is scored out of ${criterion.maxScore}.`,
      );
    }
    await repo.submitScore({
      roundId: body.roundId,
      criterionId: body.criterionId,
      participantId,
      score: body.score,
      scoredBy: user.userId,
    });
  },
};
