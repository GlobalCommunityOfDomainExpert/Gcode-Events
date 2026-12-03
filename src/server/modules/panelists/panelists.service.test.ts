import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseError } from "@/infrastructure/database/errors";
import type { SessionUser } from "@/server/auth/session";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const auth = vi.hoisted(() => ({ findUserById: vi.fn() }));
const mailer = vi.hoisted(() => ({ send: vi.fn() }));
const tickets = vi.hoisted(() => ({
  findActiveRegistration: vi.fn(),
  accountById: vi.fn(),
  insertParticipant: vi.fn(),
  freeSpeakerTickets: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("@/server/modules/participants/participants.repository", () => ({
  participantsRepository: tickets,
  SPEAKER_TICKET: "SPEAKER_INVITE",
}));

vi.mock("./panelists.repository", () => ({ panelistsRepository: repo }));
const access = vi.hoisted(() => ({
  managesEvent: vi.fn(
    async (_eventId: number, user: { role: string }) => user.role === "ADMIN",
  ),
}));
vi.mock("@/server/modules/portal/portal.access", () => access);
vi.mock("@/server/modules/auth/auth.repository", () => ({
  getAuthRepository: async () => auth,
}));
vi.mock("@/infrastructure/email", () => ({ getMailer: async () => mailer }));

const { panelistsService: svc, assertEventStaff } =
  await import("./panelists.service");

const admin: SessionUser = {
  userId: "1",
  role: "ADMIN",
  fullName: "Ada",
  email: "ada@x.com",
};
const judge: SessionUser = {
  userId: "7",
  role: "EXPERT",
  fullName: "Jo",
  email: "Jo@X.com",
};
const stranger: SessionUser = {
  userId: "9",
  role: "EXPERT",
  fullName: "St",
  email: "st@x.com",
};

const invite = {
  id: 3,
  event_id: 10,
  event_title: "Hack",
  invited_email: "jo@x.com",
  status: "INVITED",
  invited_on: new Date("2026-11-01T00:00:00Z"),
};
const panelistRow = (over = {}) => ({
  id: 3,
  event_id: 10,
  user_id: "7",
  invited_email: "jo@x.com",
  status: "ACCEPTED",
  invited_by: "1",
  invited_on: new Date("2026-11-01T00:00:00Z"),
  responded_on: null,
  ...over,
});

beforeEach(() => {
  for (const n of [
    "listByEvent",
    "getInvite",
    "findEventTitle",
    "insert",
    "respond",
    "remove",
  ])
    repo[n] = vi.fn(async () => null);
  repo.getInvite.mockResolvedValue(invite);
  repo.listByEvent.mockResolvedValue([]);
  repo.findEventTitle.mockResolvedValue("Hack");
  repo.insert.mockResolvedValue(3);
  repo.respond.mockResolvedValue(true);
  auth.findUserById.mockResolvedValue(null);
  mailer.send.mockReset();
  tickets.findActiveRegistration.mockReset().mockResolvedValue(null);
  tickets.accountById.mockReset().mockResolvedValue({ full_name: "Jo" });
  tickets.insertParticipant.mockReset().mockResolvedValue(99);
  tickets.freeSpeakerTickets.mockReset().mockResolvedValue([]);
  tickets.cancel.mockReset();
});

describe("event staff", () => {
  it("admins are staff without a lookup", async () => {
    await expect(assertEventStaff(10, admin)).resolves.toBe("admin");
    expect(repo.listByEvent).not.toHaveBeenCalled();
  });

  it("co-organizers of the event get organizer access", async () => {
    access.managesEvent.mockResolvedValueOnce(true);
    await expect(assertEventStaff(10, stranger)).resolves.toBe("admin");
  });

  it("accepted panelists are staff", async () => {
    repo.listByEvent.mockResolvedValue([panelistRow()]);
    await expect(assertEventStaff(10, judge)).resolves.toBe("panelist");
  });

  it("invited-but-not-accepted and strangers are not", async () => {
    repo.listByEvent.mockResolvedValue([panelistRow({ status: "INVITED" })]);
    await expect(assertEventStaff(10, judge)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    repo.listByEvent.mockResolvedValue([panelistRow()]);
    await expect(assertEventStaff(10, stranger)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("invite responses", () => {
  it("lets the invited account answer (email case-insensitive)", async () => {
    await svc.respond(3, "ACCEPTED", judge);
    expect(repo.respond).toHaveBeenCalledWith(3, "7", "ACCEPTED");
  });

  it("refuses anyone else, admins included", async () => {
    for (const user of [stranger, admin]) {
      await expect(svc.respond(3, "ACCEPTED", user)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    expect(repo.respond).not.toHaveBeenCalled();
  });

  it("falls back to the account's email when the session has none", async () => {
    auth.findUserById.mockResolvedValue({ email: "JO@x.com" });
    await svc.respond(3, "DECLINED", { ...judge, email: undefined });
    expect(auth.findUserById).toHaveBeenCalledWith("7");
    expect(repo.respond).toHaveBeenCalled();
  });

  it("shows the invite to its invitee and to admins only", async () => {
    await expect(svc.getInvite(3, judge)).resolves.toMatchObject({
      eventTitle: "Hack",
    });
    await expect(svc.getInvite(3, admin)).resolves.toMatchObject({ id: 3 });
    await expect(svc.getInvite(3, stranger)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("404s for an unknown invite", async () => {
    repo.getInvite.mockResolvedValue(null);
    await expect(svc.respond(3, "ACCEPTED", judge)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("rejects a status other than ACCEPTED or DECLINED", async () => {
    await expect(
      svc.respond(3, "INVITED" as never, judge),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Status must be ACCEPTED or DECLINED.",
    });
    expect(repo.respond).not.toHaveBeenCalled();
  });

  it("reports an invite deleted mid-answer with the package's text", async () => {
    repo.respond.mockResolvedValue(false);
    await expect(svc.respond(3, "ACCEPTED", judge)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Panelist invite not found.",
    });
  });
});

describe("speaker ticket", () => {
  const speaker = { ...invite, panelist_role: "SPEAKER" };

  it("is given when a speaker accepts", async () => {
    repo.getInvite.mockResolvedValue(speaker);
    await svc.respond(3, "ACCEPTED", judge);
    expect(tickets.insertParticipant).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: 10,
        userId: "7",
        category: "ATTENDEE",
        // So it stays complimentary if the speaker is later removed.
        createdBy: "SPEAKER_INVITE",
      }),
    );
  });

  it("is not duplicated, or given on decline or to a judge", async () => {
    await svc.respond(3, "ACCEPTED", judge);
    repo.getInvite.mockResolvedValue(speaker);
    await svc.respond(3, "DECLINED", judge);
    tickets.findActiveRegistration.mockResolvedValue(5);
    await svc.respond(3, "ACCEPTED", judge);
    expect(tickets.insertParticipant).not.toHaveBeenCalled();
  });
});

describe("speaker removal", () => {
  const speaker = { ...invite, id: 3, panelist_role: "SPEAKER" };
  const row = (over = {}) =>
    panelistRow({ id: 3, panelist_role: "SPEAKER", ...over });

  beforeEach(() => {
    repo.getInvite.mockResolvedValue(speaker);
    tickets.freeSpeakerTickets.mockResolvedValue([99]);
  });

  it("cancels their unpaid ticket before the invite goes", async () => {
    repo.listByEvent.mockResolvedValue([row()]);
    await svc.remove(3);
    expect(tickets.cancel).toHaveBeenCalledWith(99);
    expect(tickets.cancel.mock.invocationCallOrder[0]).toBeLessThan(
      repo.remove.mock.invocationCallOrder[0],
    );
  });

  it("does the same when they decline after accepting", async () => {
    repo.listByEvent.mockResolvedValue([row()]);
    await svc.respond(3, "DECLINED", judge);
    expect(tickets.cancel).toHaveBeenCalledWith(99);
  });

  it("leaves tickets alone for judges and for remaining speakers", async () => {
    repo.listByEvent.mockResolvedValue([row({ panelist_role: "JUDGE" })]);
    await svc.remove(3);
    repo.listByEvent.mockResolvedValue([row(), row({ id: 4 })]);
    await svc.remove(3);
    expect(tickets.cancel).not.toHaveBeenCalled();
  });
});

describe("invite", () => {
  it("records the inviter from the session and emails a judge invite", async () => {
    await expect(svc.invite(10, " New@X.com ", admin)).resolves.toEqual({
      id: 3,
    });
    expect(repo.insert).toHaveBeenCalledWith({
      eventId: 10,
      email: "new@x.com",
      invitedBy: "1",
      role: null,
      note: null,
    });
    expect(mailer.send).toHaveBeenCalledTimes(1);
    const mail = mailer.send.mock.calls[0][0];
    expect(mail.to).toBe("new@x.com");
    expect(mail.subject).toBe("You're invited to judge Hack");
    expect(mail.text).toContain("/panelist-invites/3");
  });

  it("stores the role and note, and words the email by role", async () => {
    await svc.invite(10, "new@x.com", admin, {
      role: "SPEAKER",
      note: "Day 2",
    });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({ role: "SPEAKER", note: "Day 2" }),
    );
    expect(mailer.send.mock.calls[0][0].subject).toBe(
      "You're invited to speak at Hack",
    );
  });

  it("a note without a role is a judge invite", async () => {
    await svc.invite(10, "new@x.com", admin, { note: "Round 1" });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({ role: "JUDGE", note: "Round 1" }),
    );
  });

  it("keeps the invite when the email fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mailer.send.mockRejectedValue(new Error("smtp down"));
    await expect(svc.invite(10, "new@x.com", admin)).resolves.toEqual({
      id: 3,
    });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("404s for an unknown event", async () => {
    repo.findEventTitle.mockResolvedValue(null);
    await expect(svc.invite(10, "new@x.com", admin)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Event not found",
    });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it("refuses a second invite to the same email", async () => {
    repo.listByEvent.mockResolvedValue([panelistRow()]);
    await expect(svc.invite(10, "JO@x.com", admin)).rejects.toMatchObject({
      code: "CONFLICT",
      message: "jo@x.com has already been invited.",
    });
    expect(repo.insert).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("maps a racing duplicate insert to a conflict", async () => {
    repo.insert.mockRejectedValue(new DatabaseError("dup", "UNIQUE_VIOLATION"));
    await expect(svc.invite(10, "new@x.com", admin)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(mailer.send).not.toHaveBeenCalled();
  });
});

it("myAccess reports whether the caller is an accepted panelist", async () => {
  repo.listByEvent.mockResolvedValue([panelistRow()]);
  await expect(svc.myAccess(10, judge)).resolves.toEqual({
    isAcceptedPanelist: true,
  });
  await expect(svc.myAccess(10, stranger)).resolves.toEqual({
    isAcceptedPanelist: false,
  });
});
