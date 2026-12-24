import "server-only";
import { DatabaseError } from "@/infrastructure/database";
import { getMailer } from "@/infrastructure/email";
import { isAdmin, type SessionUser } from "@/server/auth/session";
import { panelistInviteEmail } from "@/server/email/panelist-invite";
import { AppError } from "@/server/http/errors";
import { getAuthRepository } from "@/server/modules/auth/auth.repository";
import {
  participantsRepository,
  SPEAKER_TICKET,
} from "@/server/modules/participants/participants.repository";
import {
  panelistsRepository as repo,
  type PanelistInviteRow,
  type PanelistRow,
} from "./panelists.repository";
import type {
  Panelist,
  PanelistInvite,
  PanelistRole,
  PanelistStatus,
} from "./panelists.schemas";
import { managesEvent } from "@/server/modules/portal/portal.access";

function toPanelist(row: PanelistRow): Panelist {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    invitedEmail: row.invited_email,
    status: row.status as PanelistStatus,
    invitedBy: row.invited_by,
    invitedOn: row.invited_on.toISOString(),
    respondedOn: row.responded_on?.toISOString() ?? null,
    role: roleOf(row.panelist_role),
    note: row.invite_note?.trim() || null,
  };
}

function toInvite(row: PanelistInviteRow): PanelistInvite {
  return {
    id: row.id,
    eventId: row.event_id,
    eventTitle: row.event_title,
    invitedEmail: row.invited_email,
    status: row.status as PanelistStatus,
    invitedOn: row.invited_on.toISOString(),
    role: roleOf(row.panelist_role),
    note: row.invite_note?.trim() || null,
  };
}

// Rows from before the role column, or a database without it, are judges.
function roleOf(value: string | null | undefined): PanelistRole {
  return value === "MENTOR" || value === "SPEAKER" ? value : "JUDGE";
}

// Sessions from Google sign-in can lack the email claim; the account has it.
async function emailOf(user: SessionUser): Promise<string | null> {
  if (user.email) return user.email.toLowerCase();
  const account = await (await getAuthRepository()).findUserById(user.userId);
  return account?.email.toLowerCase() ?? null;
}

// Invites go to an email address; only the account with that address may
// see or answer one. (ORDS took the responder's id from the request, so
// anyone holding an invite id could make themselves a judge.) Admins may
// view any invite, but answering one links the answering account, so that's
// always the invitee's own.
async function loadOwnInvite(
  id: number,
  user: SessionUser,
  { adminMayView = false } = {},
): Promise<PanelistInviteRow> {
  const invite = await repo.getInvite(id);
  if (!invite) throw AppError.notFound("Invite");
  if (adminMayView && isAdmin(user)) return invite;
  if ((await emailOf(user)) !== invite.invited_email) {
    throw AppError.forbidden(
      "This invite was sent to a different email address. Sign in with that account to respond.",
    );
  }
  return invite;
}

// A speaker who accepts gets a complimentary attendee ticket, unless they
// already hold one. Written directly: no price, capacity or registration
// window applies, and no "you paid" confirmation goes out. Best effort, as
// the speaker role alone already opens the live room.
async function giveSpeakerTicket(eventId: number, userId: string) {
  try {
    if (
      await participantsRepository.findActiveRegistration(eventId, { userId })
    )
      return;
    const account = await participantsRepository.accountById(userId);
    if (!account) return;
    await participantsRepository.insertParticipant({
      eventId,
      userId,
      userName: account.full_name,
      quantity: 1,
      category: "ATTENDEE",
      status: "CONFIRMED",
      createdBy: SPEAKER_TICKET,
    });
  } catch (err) {
    console.error("[panelists] speaker ticket failed", eventId, err);
  }
}

// Cancels the free ticket of someone who is about to stop being a speaker.
// Call before the invite changes: an unmarked ticket is only recognised while
// the accepted speaker row exists. Paid tickets are left alone.
async function revokeSpeakerTicket(eventId: number, inviteId: number) {
  const panel = await repo.listByEvent(eventId);
  const speaking = panel.filter(
    (p) => p.status === "ACCEPTED" && roleOf(p.panelist_role) === "SPEAKER",
  );
  const leaving = speaking.find((p) => p.id === inviteId);
  if (!leaving?.user_id) return;
  // Still a speaker through another invite.
  if (speaking.some((p) => p !== leaving && p.user_id === leaving.user_id))
    return;
  const tickets = await participantsRepository.freeSpeakerTickets(
    eventId,
    leaving.user_id,
  );
  for (const id of tickets) await participantsRepository.cancel(id);
}

export async function isAcceptedPanelist(
  eventId: number,
  user: SessionUser,
): Promise<boolean> {
  return (await repo.listByEvent(eventId)).some(
    (p) => p.status === "ACCEPTED" && p.user_id === user.userId,
  );
}

// Who may see an event's judging data: its organizers (see managesEvent) and
// its accepted panelists. "admin" means organizer-level access.
export async function assertEventStaff(
  eventId: number,
  user: SessionUser,
): Promise<"admin" | "panelist"> {
  if (await managesEvent(eventId, user)) return "admin";
  if (await isAcceptedPanelist(eventId, user)) return "panelist";
  throw AppError.forbidden(
    "Only this event's organizers and judges can do that",
  );
}

export const panelistsService = {
  async list(eventId: number) {
    return (await repo.listByEvent(eventId)).map(toPanelist);
  },

  async myAccess(eventId: number, user: SessionUser) {
    return { isAcceptedPanelist: await isAcceptedPanelist(eventId, user) };
  },

  // Ported from GCODE_PANELISTS_API.invite_panelist. The invite email is
  // best effort: the invite stands even if it can't be sent.
  async invite(
    eventId: number,
    email: string,
    user: SessionUser,
    extra?: { role?: PanelistRole; note?: string },
  ) {
    const eventTitle = await repo.findEventTitle(eventId);
    if (eventTitle === null) throw AppError.notFound("Event");
    const invitedEmail = email.trim().toLowerCase();
    if (
      (await repo.listByEvent(eventId)).some(
        (p) => p.invited_email === invitedEmail,
      )
    ) {
      throw new AppError(
        "CONFLICT",
        `${invitedEmail} has already been invited.`,
      );
    }

    const role = extra?.role ?? "JUDGE";
    let id: number;
    try {
      id = await repo.insert({
        eventId,
        email: invitedEmail,
        invitedBy: user.userId,
        // No role or note keeps the column empty, which reads as a judge.
        role: extra?.role || extra?.note ? role : null,
        note: extra?.note || null,
      });
    } catch (err) {
      if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") {
        throw new AppError(
          "CONFLICT",
          `${invitedEmail} has already been invited.`,
        );
      }
      throw err;
    }

    try {
      const mailer = await getMailer();
      await mailer.send(
        panelistInviteEmail({
          to: invitedEmail,
          panelistId: id,
          eventTitle,
          role,
        }),
      );
    } catch (err) {
      console.error("[panelists] invite email failed", id, err);
    }
    return { id };
  },

  async getInvite(id: number, user: SessionUser) {
    return toInvite(await loadOwnInvite(id, user, { adminMayView: true }));
  },

  // Ported from GCODE_PANELISTS_API.respond_to_invite.
  async respond(id: number, status: PanelistStatus, user: SessionUser) {
    if (status !== "ACCEPTED" && status !== "DECLINED")
      throw AppError.badRequest("Status must be ACCEPTED or DECLINED.");
    const invite = await loadOwnInvite(id, user);
    if (status === "DECLINED")
      await revokeSpeakerTicket(invite.event_id, id);
    if (!(await repo.respond(id, user.userId, status)))
      throw AppError.badRequest("Panelist invite not found.");
    if (status === "ACCEPTED" && roleOf(invite.panelist_role) === "SPEAKER")
      await giveSpeakerTicket(invite.event_id, user.userId);
  },

  async remove(id: number) {
    const invite = await repo.getInvite(id);
    if (!invite) throw AppError.notFound("Invite");
    await revokeSpeakerTicket(invite.event_id, id);
    await repo.remove(id);
  },
};
