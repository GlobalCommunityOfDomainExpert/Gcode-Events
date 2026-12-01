import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const events = vi.hoisted(() => ({ exists: vi.fn() }));
const mailer = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("./live.repository", () => ({
  liveRepository: repo,
  createLiveRepository: () => repo,
}));
vi.mock("@/server/db/transaction", () => ({
  transaction: async (work: (tx: unknown) => unknown) => work({}),
  within: () => () => Promise.resolve({}),
}));
vi.mock("@/server/modules/events/events.repository", () => ({
  eventsRepository: events,
}));
vi.mock("@/infrastructure/email", () => ({ getMailer: async () => mailer }));

const { liveService: svc } = await import("./live.service");

const state = {
  participant_id: 500,
  participant_name: "Bo",
  already_rated: 1,
  window_closes_at: "2026-11-20T12:02:00Z",
  avg_rating: 72.5,
  rating_count: 4,
  round_id: 20,
  is_intermission: "N",
};

const attendee = { category: "ATTENDEE", event_id: 10 };
const performer = { category: "PARTICIPANT", event_id: 10 };

beforeEach(() => {
  for (const n of [
    "getState",
    "registration",
    "setPerformer",
    "markPerformed",
    "setIntermission",
    "startRatingWindow",
    "ratingWindow",
    "insertRating",
    "ratingLinkRecipients",
    "eventTitle",
    "performed",
    "roundRatings",
    "reactedRecently",
    "insertReaction",
    "reactionsSince",
  ])
    repo[n] = vi.fn(async () => null);
  repo.getState.mockResolvedValue(state);
  repo.registration.mockImplementation(async (id: number) =>
    id === 600 ? attendee : id === 500 ? performer : null,
  );
  repo.ratingWindow.mockResolvedValue({
    current_participant_id: 500,
    round_id: 20,
    is_open: 1,
  });
  repo.insertRating.mockResolvedValue(new Date("2026-11-20T12:01:00Z"));
  repo.startRatingWindow.mockResolvedValue(true);
  repo.reactedRecently.mockResolvedValue(false);
  events.exists.mockResolvedValue(true);
  mailer.send.mockReset();
});

describe("state", () => {
  it("maps the live state to booleans", async () => {
    await expect(svc.state(10, 600)).resolves.toEqual({
      participantId: 500,
      participantName: "Bo",
      alreadyRated: true,
      windowClosesAt: "2026-11-20T12:02:00Z",
      avgRating: 72.5,
      ratingCount: 4,
      roundId: 20,
      isIntermission: false,
    });
    expect(repo.getState).toHaveBeenCalledWith(10, 600);
  });

  it("reports an event that never went live", async () => {
    repo.getState.mockResolvedValue(null);
    await expect(svc.state(10)).resolves.toEqual({
      participantId: null,
      participantName: null,
      alreadyRated: false,
      windowClosesAt: null,
      avgRating: null,
      ratingCount: 0,
      roundId: null,
      isIntermission: false,
    });
  });

  it("keeps intermission with nobody on stage", async () => {
    repo.getState.mockResolvedValue({
      ...state,
      participant_id: null,
      participant_name: null,
      already_rated: 0,
      window_closes_at: null,
      avg_rating: null,
      rating_count: 0,
      round_id: null,
      is_intermission: "Y",
    });
    await expect(svc.state(10)).resolves.toMatchObject({
      participantId: null,
      isIntermission: true,
    });
  });
});

describe("organizer controls", () => {
  it("puts a participant on stage and records the performance", async () => {
    await expect(svc.setPerformer(10, 500, 20)).resolves.toMatchObject({
      participantId: 500,
    });
    expect(repo.setPerformer).toHaveBeenCalledWith(10, 500, 20);
    expect(repo.markPerformed).toHaveBeenCalledWith(500);
  });

  it("refuses an attendee, or a registration of another event", async () => {
    await expect(svc.setPerformer(10, 600)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Only a Participant-category row can be marked as performing.",
    });
    await expect(svc.setPerformer(11, 500)).rejects.toMatchObject({
      message: "Participant not found.",
    });
    expect(repo.setPerformer).not.toHaveBeenCalled();
  });

  it("can't open a rating window with nobody on stage", async () => {
    repo.startRatingWindow.mockResolvedValue(false);
    await expect(svc.startRatingWindow(10)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "No performer currently on stage.",
    });
  });

  it("toggles intermission for a known event", async () => {
    await svc.setIntermission(10, true);
    expect(repo.setIntermission).toHaveBeenCalledWith(10, true);
    events.exists.mockResolvedValue(false);
    await expect(svc.setIntermission(10, true)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("rate", () => {
  it("records the rating against the current round", async () => {
    await expect(svc.rate(600, 500, 8)).resolves.toEqual({
      createdOn: "2026-11-20T12:01:00.000Z",
    });
    expect(repo.insertRating).toHaveBeenCalledWith({
      eventId: 10,
      attendeeId: 600,
      performerId: 500,
      rating: 8,
      roundId: 20,
    });
  });

  it.each([
    ["an unknown registration", 999, 500, "Participant not found."],
    [
      "a non-attendee rater",
      500,
      500,
      "Only an Attendee-category registration can submit a rating.",
    ],
    [
      "a non-participant performer",
      600,
      600,
      "Can only rate a Participant-category registration.",
    ],
  ])("refuses %s", async (_, rater, perf, message) => {
    await expect(svc.rate(rater, perf, 8)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
    });
    expect(repo.insertRating).not.toHaveBeenCalled();
  });

  it("refuses a rater from another event", async () => {
    repo.registration.mockImplementation(async (id: number) =>
      id === 600 ? { ...attendee, event_id: 11 } : performer,
    );
    await expect(svc.rate(600, 500, 8)).rejects.toMatchObject({
      message: "Rater and performer must belong to the same event.",
    });
  });

  it.each([
    ["no live state", null],
    ["someone else on stage", { current_participant_id: 501, round_id: 20, is_open: 1 }],
    ["a closed window", { current_participant_id: 500, round_id: 20, is_open: 0 }],
  ])("says the window closed with %s", async (_, window) => {
    repo.ratingWindow.mockResolvedValue(window);
    await expect(svc.rate(600, 500, 8)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Rating window has closed.",
    });
    expect(repo.insertRating).not.toHaveBeenCalled();
  });

  it("allows one rating per performer", async () => {
    repo.insertRating.mockResolvedValue(null);
    await expect(svc.rate(600, 500, 8)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "You have already rated this performer.",
    });
  });
});

describe("rating links", () => {
  it("emails each attendee their own link and counts what went out", async () => {
    repo.eventTitle.mockResolvedValue("Idol");
    repo.ratingLinkRecipients.mockResolvedValue([
      { attendee_id: 600, user_name: "Al", email: "al@x.com" },
      { attendee_id: 601, user_name: null, email: "bo@x.com" },
    ]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mailer.send
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("down"));
    await expect(svc.sendRatingLinks(10)).resolves.toEqual({ sent: 1 });
    const first = mailer.send.mock.calls[0][0];
    expect(first.to).toBe("al@x.com");
    expect(first.subject).toBe("Rate the performances live — Idol");
    expect(first.text).toBe(
      "Rate live performances for Idol: https://events.gcode.in/events/10/rate?aid=600",
    );
    expect(mailer.send.mock.calls[1][0].html).toContain("Dear <strong>there</strong>");
    log.mockRestore();
  });

  it("404s for an unknown event", async () => {
    repo.eventTitle.mockResolvedValue(null);
    await expect(svc.sendRatingLinks(10)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mailer.send).not.toHaveBeenCalled();
  });
});

describe("reactions", () => {
  const tap = { eventId: 10, performerId: 500, emoji: "🔥", deviceToken: "device-123" };

  it("records a tap", async () => {
    await svc.react(tap);
    expect(repo.insertReaction).toHaveBeenCalledWith(tap);
  });

  it("drops a tap within a second of the last one, silently", async () => {
    repo.reactedRecently.mockResolvedValue(true);
    await expect(svc.react(tap)).resolves.toBeUndefined();
    expect(repo.insertReaction).not.toHaveBeenCalled();
  });

  it.each([
    ["an unsupported emoji", { emoji: "💩" }, "Unsupported emoji."],
    ["a short device token", { deviceToken: "abc" }, "Missing device token."],
    [
      "an attendee as performer",
      { performerId: 600 },
      "Can only react to a Participant-category registration.",
    ],
    ["another event's performer", { eventId: 11 }, "Performer must belong to this event."],
    ["an unknown performer", { performerId: 999 }, "Participant not found."],
  ])("refuses %s", async (_, over, message) => {
    await expect(svc.react({ ...tap, ...over })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
    });
    expect(repo.insertReaction).not.toHaveBeenCalled();
  });
});

it("maps round ratings and performed lists", async () => {
  repo.roundRatings.mockResolvedValue([
    { participant_id: 500, avg_rating: 80, rating_count: 3 },
  ]);
  repo.performed.mockResolvedValue([
    { participant_id: 500, performed_at: new Date("2026-11-20T12:00:00Z") },
  ]);
  await expect(svc.roundRatings(10, 20)).resolves.toEqual([
    { participantId: 500, avgRating: 80, ratingCount: 3 },
  ]);
  await expect(svc.performed(10)).resolves.toEqual([
    { participantId: 500, performedAt: "2026-11-20T12:00:00.000Z" },
  ]);
});
