import "server-only";
import { getMailer } from "@/infrastructure/email";
import { getWhatsApp } from "@/infrastructure/whatsapp";
import { transaction, within } from "@/server/db/transaction";
import { registrationConfirmedEmail } from "@/server/email/registration-confirmed";
import { submissionReceivedEmail } from "@/server/email/submission-received";
import { AppError } from "@/server/http/errors";
import {
  createParticipantsRepository,
  participantsRepository as repo,
  type AccountRow,
} from "./participants.repository";

// Ported from GCODE_EVENT_PARTICIPANTS_API.create_participant and
// submit_audio; error texts are the package's. Every way into a
// registration (free sign-up, a confirmed UPI claim, a coupon that covers
// the price, a paid order on the Node payments path) goes through
// createRegistration. The PL/SQL payments path still registers inside
// GCODE_CASHFREE_PAYMENTS_API.

export interface RegistrationInput {
  eventId: number;
  // Signed in: the account. Otherwise the guest's details.
  userId?: string;
  email?: string;
  fullName?: string;
  phone?: string;
  quantity: number;
  category: string;
  // Organizer overrides, and paid/confirmed registrations.
  skipWindowCheck: boolean;
  skipEmailVerification: boolean;
  // PENDING unless said otherwise; a paid order registers as CONFIRMED.
  status?: "PENDING" | "CONFIRMED";
}

/**
 * Registers someone for an event and returns the registration id. Someone
 * already actively registered gets their existing id back (no error, no
 * second row). The confirmation email and WhatsApp go out after the
 * registration is committed, best effort.
 */
export async function createRegistration(input: RegistrationInput): Promise<number> {
  const existing = await repo.findActiveRegistration(input.eventId, {
    userId: input.userId,
    email: input.email,
  });
  if (existing) return existing;

  const quantity = input.quantity ?? 1;
  const category = input.category || "ATTENDEE";
  const participant = category === "PARTICIPANT";
  if (quantity < 1) throw AppError.badRequest("Ticket quantity must be at least 1.");

  const event = await repo.registrationEvent(input.eventId);
  if (!event) throw AppError.notFound("Event");

  const maxPerReg = participant
    ? event.participant_max_tickets_per_registration
    : event.max_tickets_per_registration;
  if (maxPerReg !== null && quantity > maxPerReg)
    throw AppError.badRequest(`Maximum ${maxPerReg} ticket(s) allowed per registration.`);

  // The package skipped this for signed-in users too, so they could sign
  // up outside the window; now only the explicit override skips it.
  if (!input.skipWindowCheck) {
    const notOpen = participant ? event.participant_not_open : event.attendee_not_open;
    const closed = participant ? event.participant_closed : event.attendee_closed;
    if (notOpen) throw AppError.badRequest("Registration has not opened yet.");
    if (closed) throw AppError.badRequest("Registration is closed.");
  }

  const capacity = participant ? event.participant_capacity : event.max_attendees;
  if (capacity !== null) {
    const booked = await repo.booked(input.eventId, category);
    if (booked + quantity > capacity) {
      throw AppError.badRequest(
        `Only ${capacity - booked} ${participant ? "spot(s)" : "ticket(s)"} left for this event.`,
      );
    }
  }

  // The account and the registration are committed together.
  const { participantId, account } = await transaction(async (tx) => {
    const r = createParticipantsRepository(within(tx));
    const account = await resolveAccount(r, input);
    const participantId = await r.insertParticipant({
      eventId: input.eventId,
      userId: account.user_id,
      userName: account.full_name,
      quantity,
      category,
      status: input.status ?? "PENDING",
    });
    return { participantId, account };
  });

  await sendConfirmation({
    account,
    eventId: input.eventId,
    participantId,
    quantity,
    category,
    event,
  });
  return participantId;
}

// The account behind a registration: the signed-in one, an existing one
// with the guest's email, or a new light account for a verified guest.
async function resolveAccount(
  r: ReturnType<typeof createParticipantsRepository>,
  input: RegistrationInput,
): Promise<AccountRow> {
  if (input.userId) {
    const account = await r.accountById(input.userId);
    if (!account) throw AppError.notFound("Account");
    return account;
  }
  const email = input.email ?? "";
  const found = await r.accountByEmail(email);
  if (found) return found;

  const pending = await r.pendingSignUp(email);
  if (pending?.is_verified !== "Y" && !input.skipEmailVerification) {
    throw AppError.badRequest(
      "Email not verified. Please verify your email before registering.",
    );
  }
  const phoneVerified = pending?.is_phone_verified ?? "N";
  const userId = await r.insertAccount({
    email,
    fullName: input.fullName ?? null,
    phone: input.phone ?? null,
    phoneVerified,
  });
  const account: AccountRow | null = userId
    ? {
        user_id: userId,
        email,
        full_name: input.fullName ?? null,
        phone: input.phone ?? null,
        is_phone_verified: phoneVerified,
      }
    : // Created by someone else in the meantime: use theirs.
      await r.accountByEmail(email);
  if (!account) throw new Error(`Account for ${email} vanished`);
  await r.deletePendingSignUp(email);
  return account;
}

async function sendConfirmation(p: {
  account: AccountRow;
  eventId: number;
  participantId: number;
  quantity: number;
  category: string;
  event: NonNullable<Awaited<ReturnType<typeof repo.registrationEvent>>>;
}) {
  const participant = p.category === "PARTICIPANT";
  try {
    const mailer = await getMailer();
    await mailer.send(
      registrationConfirmedEmail({
        to: p.account.email,
        fullName: p.account.full_name,
        eventId: p.eventId,
        participantId: p.participantId,
        eventTitle: p.event.title,
        startDate: p.event.start_date,
        where: p.event.venue_address ?? p.event.city,
        passLabel: participant
          ? (p.event.participant_label ?? "Participant")
          : (p.event.attendee_label ?? "Attendee"),
        quantity: p.quantity,
        unitPrice: participant ? p.event.participant_price : p.event.ticket_price,
      }),
    );
  } catch (err) {
    console.error("[participants] confirmation email failed", p.participantId, err);
  }

  // The WhatsApp thank-you is for Participants who verified their phone.
  if (participant && p.account.is_phone_verified === "Y" && p.account.phone) {
    try {
      await getWhatsApp().sendEventUpdate({
        phone: p.account.phone,
        fullName: p.account.full_name,
        message: `Thanks for registering as a Participant for ${p.event.title}! We're excited to have you.`,
        eventId: p.eventId,
        template: "participant_registration_thanks",
      });
    } catch (err) {
      console.error("[participants] WhatsApp thank-you failed", p.participantId, err);
    }
  }
}

/**
 * Ported from submit_audio: stores the recording's URL if the submission
 * window is open, then sends the receipt (email, and WhatsApp to a verified
 * phone), best effort.
 */
export async function recordAudioSubmission(id: number, url: string): Promise<Date | null> {
  const window = await repo.submissionWindow(id);
  if (!window) throw AppError.badRequest("Participant not found.");
  if (!window.is_open) throw AppError.badRequest("Submission window has closed.");
  const submittedOn = await repo.saveAudio(id, url);

  const who = await repo.submitter(id).catch(() => null);
  if (who?.email) {
    try {
      const mailer = await getMailer();
      await mailer.send(
        submissionReceivedEmail({
          to: who.email,
          fullName: who.full_name,
          participantId: id,
          eventTitle: who.event_title,
          audioUrl: url,
        }),
      );
    } catch (err) {
      console.error("[participants] submission email failed", id, err);
    }
  }
  if (who?.is_phone_verified === "Y" && who.phone) {
    try {
      await getWhatsApp().sendSubmissionReceived({
        phone: who.phone,
        fullName: who.full_name,
        eventTitle: who.event_title,
      });
    } catch (err) {
      console.error("[participants] submission WhatsApp failed", id, err);
    }
  }
  return submittedOn;
}
