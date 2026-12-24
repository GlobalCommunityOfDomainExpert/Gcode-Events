import "server-only";
import { getMailer } from "@/infrastructure/email";
import { transaction, within } from "@/server/db/transaction";
import { ratingInviteEmail } from "@/server/email/rating-invite";
import { AppError } from "@/server/http/errors";
import { eventsRepository } from "@/server/modules/events/events.repository";
import { createLiveRepository, liveRepository as repo } from "./live.repository";
import type {
  LiveState,
  PerformedParticipant,
  Reaction,
  RoundRatingSummary,
} from "./live.schemas";

// Ported from GCODE_RATINGS_API; error texts are the package's.

const REACTION_EMOJI = ["👏", "🔥", "❤️", "👍"];

const NOT_FOUND = "Participant not found.";
const WINDOW_CLOSED = "Rating window has closed.";

async function assertEventExists(eventId: number) {
  if (!(await eventsRepository.exists(eventId)))
    throw AppError.notFound("Event");
}

export const liveService = {
  // Public: the rate page, the scoreboard and the judge page follow this.
  async state(eventId: number, attendeeId?: number): Promise<LiveState> {
    const row = await repo.getState(eventId, attendeeId ?? null);
    const ratingCount = row?.rating_count ?? 0;
    return {
      participantId: row?.participant_id ?? null,
      participantName: row?.participant_name ?? null,
      alreadyRated: (row?.already_rated ?? 0) > 0,
      windowClosesAt: row?.window_closes_at ?? null,
      avgRating: ratingCount > 0 ? (row?.avg_rating ?? null) : null,
      ratingCount,
      roundId: row?.round_id ?? null,
      isIntermission: row?.is_intermission === "Y",
    };
  },

  // Organizer controls (admin routes). Each returns the new state.

  // Puts a Participant on stage (closing any open rating window) and
  // records when they first performed.
  async setPerformer(eventId: number, participantId: number, roundId?: number) {
    const reg = await repo.registration(participantId);
    if (!reg || reg.event_id !== eventId) throw AppError.badRequest(NOT_FOUND);
    if (reg.category !== "PARTICIPANT") {
      throw AppError.badRequest(
        "Only a Participant-category row can be marked as performing.",
      );
    }
    await transaction(async (tx) => {
      const live = createLiveRepository(within(tx));
      await live.setPerformer(eventId, participantId, roundId ?? null);
      await live.markPerformed(participantId);
    });
    return this.state(eventId);
  },

  async setIntermission(eventId: number, active: boolean) {
    await assertEventExists(eventId);
    await repo.setIntermission(eventId, active);
    return this.state(eventId);
  },

  async startRatingWindow(eventId: number) {
    if (!(await repo.startRatingWindow(eventId)))
      throw AppError.badRequest("No performer currently on stage.");
    return this.state(eventId);
  },

  // :attendeeId is the rater's own Attendee registration, from their
  // rating link (the same bearer-link model as ?pid=). One rating per
  // performer, only while that performer's window is open.
  async rate(attendeeId: number, performerId: number, rating: number) {
    const [rater, performer] = await Promise.all([
      repo.registration(attendeeId),
      repo.registration(performerId),
    ]);
    if (!rater || !performer) throw AppError.badRequest(NOT_FOUND);
    if (rater.category !== "ATTENDEE") {
      throw AppError.badRequest(
        "Only an Attendee-category registration can submit a rating.",
      );
    }
    if (performer.category !== "PARTICIPANT") {
      throw AppError.badRequest(
        "Can only rate a Participant-category registration.",
      );
    }
    if (rater.event_id !== performer.event_id) {
      throw AppError.badRequest(
        "Rater and performer must belong to the same event.",
      );
    }

    const window = await repo.ratingWindow(rater.event_id);
    if (
      !window ||
      window.current_participant_id !== performerId ||
      !window.is_open
    )
      throw AppError.badRequest(WINDOW_CLOSED);

    const createdOn = await repo.insertRating({
      eventId: rater.event_id,
      attendeeId,
      performerId,
      rating,
      roundId: window.round_id,
    });
    if (!createdOn)
      throw AppError.badRequest("You have already rated this performer.");
    return { createdOn: createdOn.toISOString() };
  },

  // Emails every Attendee registration with an account its rating link.
  // Each send is best effort; returns how many went out.
  async sendRatingLinks(eventId: number) {
    const eventTitle = await repo.eventTitle(eventId);
    if (eventTitle === null) throw AppError.notFound("Event");
    const recipients = await repo.ratingLinkRecipients(eventId);
    const mailer = await getMailer();
    let sent = 0;
    for (const r of recipients) {
      try {
        await mailer.send(
          ratingInviteEmail({
            to: r.email,
            fullName: r.user_name,
            eventId,
            eventTitle,
            attendeeId: Number(r.attendee_id),
          }),
        );
        sent++;
      } catch (err) {
        console.error("[live] rating link email failed", r.attendee_id, err);
      }
    }
    return { sent };
  },

  async performed(eventId: number): Promise<PerformedParticipant[]> {
    return (await repo.performed(eventId)).map((r) => ({
      participantId: r.participant_id,
      performedAt: r.performed_at.toISOString(),
    }));
  },

  async roundRatings(
    eventId: number,
    roundId: number,
  ): Promise<RoundRatingSummary[]> {
    return (await repo.roundRatings(eventId, roundId)).map((r) => ({
      participantId: r.participant_id,
      avgRating: r.avg_rating,
      ratingCount: r.rating_count,
    }));
  },

  // Anonymous taps. Throttled to one per device per second: faster taps
  // are dropped silently, not reported as errors.
  async react(input: {
    eventId: number;
    performerId: number;
    emoji: string;
    deviceToken: string;
  }) {
    if (!REACTION_EMOJI.includes(input.emoji))
      throw AppError.badRequest("Unsupported emoji.");
    if (!input.deviceToken || input.deviceToken.length < 8)
      throw AppError.badRequest("Missing device token.");
    const performer = await repo.registration(input.performerId);
    if (!performer) throw AppError.badRequest(NOT_FOUND);
    if (performer.category !== "PARTICIPANT") {
      throw AppError.badRequest(
        "Can only react to a Participant-category registration.",
      );
    }
    if (performer.event_id !== input.eventId)
      throw AppError.badRequest("Performer must belong to this event.");
    if (await repo.reactedRecently(input.deviceToken)) return;
    await repo.insertReaction(input);
  },

  async reactionsSince(
    performerId: number,
    sinceId: number,
  ): Promise<Reaction[]> {
    return (await repo.reactionsSince(performerId, sinceId)).map((r) => ({
      id: Number(r.id),
      emoji: r.emoji,
    }));
  },
};
