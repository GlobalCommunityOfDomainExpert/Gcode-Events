import "server-only";
import { getMailer } from "@/infrastructure/email";
import { teamInviteEmail } from "@/server/email/team-invite";
import { AppError } from "@/server/http/errors";
import { getAuthRepository } from "@/server/modules/auth/auth.repository";
import { hashToken, newToken } from "./portal.tokens";
import {
  getEvent,
  isManager,
  isOwner,
  requireManager,
  roleCan,
  scopeOf,
  utcMs,
} from "./portal.access";
import { portalRepository as repo, type LinkRole } from "./portal.repository";
import type {
  ShareLinkItem,
  SharedAccessResult,
  SharedDataResult,
  TeamMemberItem,
  TeamRoleCode,
} from "./portal.schemas";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK_ROLES: LinkRole[] = [
  "VENUE_PARTNER",
  "SPONSOR",
  "CHECK_IN",
  "FINANCE",
];
const DAY = 86_400_000;

const notValid = () => new AppError("NOT_FOUND", "This link is not valid");

async function memberById(id: number) {
  const row = await repo.teamMember(id);
  if (!row) throw AppError.notFound("Team member");
  return row;
}

async function emailOfAccount(userId: string): Promise<string | null> {
  const account = await (await getAuthRepository()).findUserById(userId);
  return account?.email.toLowerCase() ?? null;
}

/** Best effort: the invite stands if the mail can't be sent. */
async function emailInvite(
  eventId: number,
  mail: Parameters<typeof teamInviteEmail>[0],
): Promise<boolean> {
  try {
    const mailer = await getMailer();
    await mailer.send(teamInviteEmail(mail));
    return true;
  } catch (err) {
    console.error("[team] invite email failed", eventId, err);
    return false;
  }
}

/** Who is checking people in: a manager, or a CHECK_IN link / invite. */
async function checkInActor(
  eventId: number,
  userId: string | null,
  token: string | null,
): Promise<string> {
  const ev = await getEvent(eventId);
  if (userId && (await isManager(ev, userId))) return userId;
  if (token) {
    const s = await scopeOf(token);
    if (s && !s.expired && s.eventId === eventId && s.role === "CHECK_IN")
      return s.kind === "link" ? `link:${s.viewer}` : `invite:${s.viewer}`;
  }
  throw AppError.forbidden("You cannot check people in for this event");
}

export const teamService = {
  // ---------------------------------------------------------------- team
  async list(eventId: number, userId: string): Promise<TeamMemberItem[]> {
    await requireManager(eventId, userId);
    // token_hash is never returned.
    return (await repo.teamByEvent(eventId)).map((r) => ({
      id: r.id,
      eventId: r.event_id,
      email: r.email,
      role: r.role,
      status: r.status,
      invitedOn: r.invited_on,
    }));
  },

  /**
   * Emails the invite link and returns the token once (only its hash is
   * stored). The mail is best effort: the invite stands if it can't be sent.
   */
  async invite(
    eventId: number,
    userId: string,
    emailRaw: string,
    role: TeamRoleCode,
  ): Promise<{ token: string; emailed: boolean }> {
    const ev = await requireManager(eventId, userId);
    const email = emailRaw.trim().toLowerCase();
    if (!EMAIL.test(email)) throw AppError.badRequest("Enter a valid email");
    // Full edit and email powers stay with the organizer.
    if (role === "CO_ORGANIZER" && !(await isOwner(ev, userId)))
      throw AppError.forbidden("Only the organizer can add a co-organizer");
    const token = newToken();
    const added = await repo.addTeamMember({
      eventId,
      email,
      role,
      tokenHash: hashToken(token),
      invitedBy: userId,
    });
    if (!added)
      throw new AppError("CONFLICT", "That email is already on the team");
    const emailed = await emailInvite(eventId, {
      to: email,
      token,
      eventTitle: ev.title,
      role,
    });
    return { token, emailed };
  },

  /**
   * A fresh link for a pending invite, emailed again. Only the hash is
   * stored, so the old link can't be sent twice; it stops working.
   */
  async resend(
    id: number,
    userId: string,
  ): Promise<{ token: string; emailed: boolean }> {
    const row = await memberById(id);
    const ev = await requireManager(row.event_id, userId);
    if (row.role === "CO_ORGANIZER" && !(await isOwner(ev, userId)))
      throw AppError.forbidden("Only the organizer can invite a co-organizer");
    if (row.status !== "INVITED")
      throw AppError.badRequest("They have already accepted");
    const token = newToken();
    await repo.setTeamToken(id, hashToken(token));
    const emailed = await emailInvite(row.event_id, {
      to: row.email,
      token,
      eventTitle: ev.title,
      role: row.role,
    });
    return { token, emailed };
  },

  async setRole(id: number, userId: string, role: TeamRoleCode) {
    const row = await memberById(id);
    const ev = await requireManager(row.event_id, userId);
    if (
      (role === "CO_ORGANIZER" || row.role === "CO_ORGANIZER") &&
      !(await isOwner(ev, userId))
    )
      throw AppError.forbidden("Only the organizer can change a co-organizer");
    await repo.setTeamRole(id, role);
  },

  async remove(id: number, userId: string) {
    const row = await memberById(id);
    const ev = await requireManager(row.event_id, userId);
    if (row.role === "CO_ORGANIZER" && !(await isOwner(ev, userId)))
      throw AppError.forbidden("Only the organizer can remove a co-organizer");
    await repo.removeTeamMember(id);
  },

  // --------------------------------------------------------- share links
  async listLinks(eventId: number, userId: string): Promise<ShareLinkItem[]> {
    await requireManager(eventId, userId);
    return (await repo.linksByEvent(eventId)).map((r) => ({
      id: r.id,
      eventId: r.event_id,
      label: r.label,
      role: r.role,
      createdOn: r.created_on,
      expiresOn: r.expires_on,
      views: r.views,
    }));
  },

  /** Returns the link token once. Only its hash is stored. */
  async createLink(
    eventId: number,
    userId: string,
    label: string,
    role: TeamRoleCode,
    expiry: "7D" | "30D" | "EVENT_END" | "NEVER",
  ): Promise<{ id: number; token: string }> {
    const ev = await requireManager(eventId, userId);
    if (!label) throw AppError.badRequest("Give the link a label");
    // No co-organizer links: that role edits the event, so it needs an account.
    if (!LINK_ROLES.includes(role as LinkRole))
      throw AppError.badRequest(
        "Links cannot grant that role. Invite by email instead",
      );
    const expiresOn =
      expiry === "7D"
        ? new Date(Date.now() + 7 * DAY)
        : expiry === "30D"
          ? new Date(Date.now() + 30 * DAY)
          : expiry === "EVENT_END"
            ? // a day of slack after the end, so the link works through the wrap-up
              new Date(
                (utcMs(ev.end_ist) ?? utcMs(ev.start_ist) ?? Date.now()) + DAY,
              )
            : null;
    const token = newToken();
    const id = await repo.addLink({
      eventId,
      label,
      role: role as LinkRole,
      tokenHash: hashToken(token),
      createdBy: userId,
      expiresOn,
    });
    return { id, token };
  },

  async revokeLink(id: number, userId: string) {
    const row = await repo.link(id);
    if (!row) throw AppError.notFound("Link");
    await requireManager(row.event_id, userId);
    await repo.revokeLink(id);
  },

  // --------------------------------------------------------- shared view
  /** Reads only: opening the page must change nothing (see open). */
  async access(token: string): Promise<SharedAccessResult> {
    const s = await scopeOf(token);
    if (!s) throw notValid();
    return {
      eventId: s.eventId,
      role: s.role,
      kind: s.kind,
      viewer: s.viewer,
      expired: s.expired,
    };
  },

  /**
   * Counts a link view, or activates an invite. Idempotent: opening an invite
   * twice never makes two members.
   */
  async open(token: string, userId: string | null) {
    const s = await scopeOf(token);
    if (!s) throw notValid();
    if (s.expired) return;
    if (s.kind === "link") {
      await repo.countLinkView(s.row.id);
      return;
    }
    const m = s.row;
    if (m.role === "CO_ORGANIZER" && !userId)
      throw AppError.unauthenticated("Sign in to accept a co-organizer invite");
    if (m.status === "ACTIVE" && (m.user_id || !userId)) return;
    // Only the invited address may be bound to the invite: whoever is bound
    // holds a co-organizer's powers, so a forwarded link must not be enough.
    const invited =
      !!userId && (await emailOfAccount(userId)) === m.email.toLowerCase();
    if (m.role === "CO_ORGANIZER" && !invited)
      throw AppError.forbidden(
        `This invite was sent to ${m.email}. Sign in with that account to accept it.`,
      );
    await repo.activateTeamMember(m.id, invited ? userId : null);
  },

  /** Everything a shared view shows, cut down to the role. Never contacts. */
  async data(token: string): Promise<SharedDataResult> {
    const s = await scopeOf(token);
    if (!s || s.expired) throw notValid();
    const out: SharedDataResult = { guests: null, arrived: null, money: null };
    if (roleCan(s.role, "attendees"))
      out.guests = (await repo.participants(s.eventId))
        .filter((p) => p.active === "Y")
        .map((p) => ({
          id: p.id,
          name: p.full_name ?? "Guest",
          category: p.category,
        }));
    if (roleCan(s.role, "checkIn") || roleCan(s.role, "overview"))
      out.arrived = await repo.checkIns(s.eventId);
    if (roleCan(s.role, "money")) {
      const m = await repo.money(s.eventId);
      out.money = {
        pendingClaims: Number(m?.pending_claims ?? 0),
        pendingAmount: Number(m?.pending_amount ?? 0),
        activeCoupons: Number(m?.active_coupons ?? 0),
      };
    }
    return out;
  },

  // ------------------------------------------------------------ check-in
  async checkIns(
    eventId: number,
    userId: string | null,
    token: string | null,
  ): Promise<number[]> {
    await checkInActor(eventId, userId, token);
    return repo.checkIns(eventId);
  },

  async setCheckIn(
    eventId: number,
    userId: string | null,
    token: string | null,
    participantId: number,
    arrived: boolean,
  ) {
    const by = await checkInActor(eventId, userId, token);
    const parts = await repo.participants(eventId);
    if (!parts.some((p) => p.id === participantId))
      throw AppError.notFound("Participant");
    if (arrived) await repo.checkIn(eventId, participantId, by);
    else await repo.undoCheckIn(eventId, participantId);
  },
};
