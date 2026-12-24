import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const mailer = vi.hoisted(() => ({ send: vi.fn() }));
const whatsapp = vi.hoisted(() => ({
  sendEventUpdate: vi.fn(),
  sendSubmissionReceived: vi.fn(),
}));

vi.mock("./participants.repository", () => ({
  createParticipantsRepository: () => repo,
  participantsRepository: repo,
}));
vi.mock("@/server/db/transaction", () => ({
  transaction: async (work: (tx: unknown) => unknown) => work({}),
  within: () => () => Promise.resolve({}),
}));
vi.mock("@/infrastructure/email", () => ({ getMailer: async () => mailer }));
vi.mock("@/infrastructure/whatsapp", () => ({ getWhatsApp: () => whatsapp }));

const { createRegistration, recordAudioSubmission } = await import("./registration");

const event = (over = {}) => ({
  title: "Idol",
  start_date: new Date("2026-12-01T13:30:00Z"), // 19:00 IST
  city: "Bengaluru",
  venue_address: null,
  attendee_label: null,
  participant_label: "Singer",
  ticket_price: 250,
  participant_price: 500,
  max_attendees: null,
  max_tickets_per_registration: null,
  participant_capacity: null,
  participant_max_tickets_per_registration: null,
  attendee_not_open: 0,
  attendee_closed: 0,
  participant_not_open: 0,
  participant_closed: 0,
  ...over,
});
const account = {
  user_id: "7",
  email: "bo@x.com",
  full_name: "Bo",
  phone: "+919876543210",
  is_phone_verified: "Y",
};
const signedIn = {
  eventId: 10,
  userId: "7",
  quantity: 2,
  category: "ATTENDEE",
  skipWindowCheck: false,
  skipEmailVerification: false,
};
const guest = {
  eventId: 10,
  email: "g@x.com",
  fullName: "Gee",
  phone: "+911234567",
  quantity: 1,
  category: "ATTENDEE",
  skipWindowCheck: false,
  skipEmailVerification: false,
};

beforeEach(() => {
  for (const n of [
    "findActiveRegistration",
    "registrationEvent",
    "booked",
    "accountById",
    "accountByEmail",
    "pendingSignUp",
    "insertAccount",
    "deletePendingSignUp",
    "insertParticipant",
    "submissionWindow",
    "saveAudio",
    "submitter",
  ])
    repo[n] = vi.fn(async () => null);
  repo.registrationEvent.mockResolvedValue(event());
  repo.booked.mockResolvedValue(0);
  repo.accountById.mockResolvedValue(account);
  repo.insertParticipant.mockResolvedValue(900);
  repo.pendingSignUp.mockResolvedValue({ is_verified: "Y", is_phone_verified: "N" });
  repo.insertAccount.mockResolvedValue("55");
  mailer.send.mockReset();
  whatsapp.sendEventUpdate.mockReset();
  whatsapp.sendSubmissionReceived.mockReset();
});

describe("createRegistration", () => {
  it("registers a signed-in user and emails the ticket", async () => {
    await expect(createRegistration(signedIn)).resolves.toBe(900);
    expect(repo.insertParticipant).toHaveBeenCalledWith({
      eventId: 10,
      userId: "7",
      userName: "Bo",
      quantity: 2,
      category: "ATTENDEE",
      status: "PENDING",
    });
    const mail = mailer.send.mock.calls[0][0];
    expect(mail.to).toBe("bo@x.com");
    expect(mail.subject).toBe("You're registered for Idol");
    expect(mail.text).toBe(
      "You're registered for Idol. Booking reference: GCODE-P900. View your ticket: https://events.gcode.in/events/10/registered?pid=900",
    );
    // IST, the attendee label default, and price × quantity.
    expect(mail.html).toContain("19:00 IST &nbsp;|&nbsp; 01 Dec 2026");
    expect(mail.html).toContain(">Attendee</td>");
    expect(mail.html).toContain("₹500.00");
    expect(mail.html).toContain("data=GCODE-PARTICIPANT-900");
    // Attendees get no WhatsApp.
    expect(whatsapp.sendEventUpdate).not.toHaveBeenCalled();
  });

  it("registers a paid order as CONFIRMED", async () => {
    await createRegistration({ ...signedIn, status: "CONFIRMED" });
    expect(repo.insertParticipant).toHaveBeenCalledWith(
      expect.objectContaining({ status: "CONFIRMED" }),
    );
  });

  it("returns the existing registration instead of a second one", async () => {
    repo.findActiveRegistration.mockResolvedValue(321);
    await expect(createRegistration(signedIn)).resolves.toBe(321);
    expect(repo.insertParticipant).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it.each([
    ["a quantity below 1", { quantity: 0 }, {}, "Ticket quantity must be at least 1."],
    [
      "too many tickets",
      { quantity: 3 },
      { max_tickets_per_registration: 2 },
      "Maximum 2 ticket(s) allowed per registration.",
    ],
    ["a window that hasn't opened", {}, { attendee_not_open: 1 }, "Registration has not opened yet."],
    ["a closed window", {}, { attendee_closed: 1 }, "Registration is closed."],
  ])("refuses %s", async (_, over, eventOver, message) => {
    repo.registrationEvent.mockResolvedValue(event(eventOver));
    await expect(createRegistration({ ...signedIn, ...over })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
    });
    expect(repo.insertParticipant).not.toHaveBeenCalled();
  });

  it("checks the window for signed-in users too, unless told to skip it", async () => {
    repo.registrationEvent.mockResolvedValue(event({ attendee_closed: 1 }));
    await expect(createRegistration(signedIn)).rejects.toMatchObject({
      message: "Registration is closed.",
    });
    await expect(
      createRegistration({ ...signedIn, skipWindowCheck: true }),
    ).resolves.toBe(900);
  });

  it("uses the participant window, limits and capacity for participants", async () => {
    repo.registrationEvent.mockResolvedValue(
      event({ attendee_closed: 1, participant_capacity: 10 }),
    );
    repo.booked.mockResolvedValue(9);
    await expect(
      createRegistration({ ...signedIn, category: "PARTICIPANT" }),
    ).rejects.toMatchObject({ message: "Only 1 spot(s) left for this event." });
    expect(repo.booked).toHaveBeenCalledWith(10, "PARTICIPANT");
  });

  it("caps attendees at max_attendees", async () => {
    repo.registrationEvent.mockResolvedValue(event({ max_attendees: 5 }));
    repo.booked.mockResolvedValue(4);
    await expect(createRegistration(signedIn)).rejects.toMatchObject({
      message: "Only 1 ticket(s) left for this event.",
    });
  });

  it("thanks a participant with a verified phone on WhatsApp", async () => {
    await createRegistration({ ...signedIn, category: "PARTICIPANT", quantity: 1 });
    expect(whatsapp.sendEventUpdate).toHaveBeenCalledWith({
      phone: "+919876543210",
      fullName: "Bo",
      message: "Thanks for registering as a Participant for Idol! We're excited to have you.",
      eventId: 10,
      template: "participant_registration_thanks",
    });
    expect(mailer.send.mock.calls[0][0].html).toContain(">Singer</td>");
  });

  it("keeps the registration when the email or WhatsApp fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mailer.send.mockRejectedValue(new Error("mail down"));
    whatsapp.sendEventUpdate.mockRejectedValue(new Error("meta down"));
    await expect(
      createRegistration({ ...signedIn, category: "PARTICIPANT", quantity: 1 }),
    ).resolves.toBe(900);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  describe("guests", () => {
    it("uses an existing account with the email", async () => {
      repo.accountByEmail.mockResolvedValue({ ...account, user_id: "8" });
      await createRegistration(guest);
      expect(repo.insertAccount).not.toHaveBeenCalled();
      expect(repo.insertParticipant).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "8" }),
      );
    });

    it("creates a light account for a verified email and clears the OTP row", async () => {
      await createRegistration(guest);
      expect(repo.insertAccount).toHaveBeenCalledWith({
        email: "g@x.com",
        fullName: "Gee",
        phone: "+911234567",
        phoneVerified: "N",
      });
      expect(repo.deletePendingSignUp).toHaveBeenCalledWith("g@x.com");
      expect(repo.insertParticipant).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "55", userName: "Gee" }),
      );
      expect(mailer.send.mock.calls[0][0].to).toBe("g@x.com");
    });

    it("needs a verified email unless told to skip that", async () => {
      repo.pendingSignUp.mockResolvedValue(null);
      await expect(createRegistration(guest)).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Email not verified. Please verify your email before registering.",
      });
      await expect(
        createRegistration({ ...guest, skipEmailVerification: true }),
      ).resolves.toBe(900);
    });

    it("uses the account someone else created in the meantime", async () => {
      repo.insertAccount.mockResolvedValue(null);
      repo.accountByEmail
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...account, user_id: "9" });
      await createRegistration(guest);
      expect(repo.insertParticipant).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "9" }),
      );
    });
  });

  it("404s for an unknown event", async () => {
    repo.registrationEvent.mockResolvedValue(null);
    await expect(createRegistration(signedIn)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("recordAudioSubmission", () => {
  beforeEach(() => {
    repo.submissionWindow.mockResolvedValue({ event_id: 10, is_open: 1 });
    repo.saveAudio.mockResolvedValue(new Date("2026-12-01T10:00:00Z"));
    repo.submitter.mockResolvedValue({
      full_name: "Bo",
      event_id: 10,
      event_title: "Idol",
      email: "bo@x.com",
      phone: "+919876543210",
      is_phone_verified: "Y",
    });
  });

  it("stores the URL and sends the receipts", async () => {
    await expect(recordAudioSubmission(900, "https://o/a.webm")).resolves.toEqual(
      new Date("2026-12-01T10:00:00Z"),
    );
    expect(repo.saveAudio).toHaveBeenCalledWith(900, "https://o/a.webm");
    const mail = mailer.send.mock.calls[0][0];
    expect(mail.subject).toBe("We've received your submission — Idol");
    expect(mail.text).toBe(
      "We've received your submission for Idol. View it: https://o/a.webm",
    );
    expect(mail.html).toContain("GCODE-S900");
    expect(whatsapp.sendSubmissionReceived).toHaveBeenCalledWith({
      phone: "+919876543210",
      fullName: "Bo",
      eventTitle: "Idol",
    });
  });

  it("refuses after the window and for an unknown registration", async () => {
    repo.submissionWindow.mockResolvedValue({ event_id: 10, is_open: 0 });
    await expect(recordAudioSubmission(900, "u")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Submission window has closed.",
    });
    repo.submissionWindow.mockResolvedValue(null);
    await expect(recordAudioSubmission(900, "u")).rejects.toMatchObject({
      message: "Participant not found.",
    });
    expect(repo.saveAudio).not.toHaveBeenCalled();
  });

  it("skips the receipts there's no address or verified phone for", async () => {
    repo.submitter.mockResolvedValue({
      full_name: "Bo",
      event_id: 10,
      event_title: "Idol",
      email: null,
      phone: "+91",
      is_phone_verified: "N",
    });
    await recordAudioSubmission(900, "u");
    expect(mailer.send).not.toHaveBeenCalled();
    expect(whatsapp.sendSubmissionReceived).not.toHaveBeenCalled();
  });
});
