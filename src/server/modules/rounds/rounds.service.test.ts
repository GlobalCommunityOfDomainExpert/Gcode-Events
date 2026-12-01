import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/server/auth/session";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const participants = vi.hoisted(() => ({ getById: vi.fn() }));
const staff = vi.hoisted(() => ({ assertEventStaff: vi.fn() }));
const events = vi.hoisted(() => ({ exists: vi.fn() }));
const mailer = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("./rounds.repository", () => ({
  roundsRepository: repo,
  createRoundsRepository: () => repo,
}));
vi.mock("@/server/db/transaction", () => ({
  transaction: async (work: (tx: unknown) => unknown) => work({}),
  within: () => () => Promise.resolve({}),
}));
vi.mock("@/infrastructure/email", () => ({ getMailer: async () => mailer }));
vi.mock("@/server/modules/participants/participants.repository", () => ({
  participantsRepository: participants,
}));
vi.mock("@/server/modules/panelists/panelists.service", () => staff);
vi.mock("@/server/modules/events/events.repository", () => ({
  eventsRepository: events,
}));

const {
  roundsService: svc,
  replaceRounds,
  toRoundTime,
} = await import("./rounds.service");

const judge: SessionUser = {
  userId: "7",
  role: "EXPERT",
  fullName: "Jo",
  email: "jo@x.com",
};

const round = {
  id: 20,
  event_id: 10,
  sort_order: 0,
  name: "Audition",
  description: null,
  mode: "OFFLINE",
  start_time: null,
  end_time: null,
  judge_weight: 70,
  audience_weight: 30,
  judge_scoring_enabled: "Y",
  audience_scoring_enabled: "N",
  rubric: JSON.stringify([
    { id: 31, round_id: 20, sort_order: 0, label: "Vocals", max_score: 10 },
  ]),
};

beforeEach(() => {
  for (const n of [
    "listRounds",
    "updateRound",
    "insertRound",
    "updateCriterion",
    "insertCriterion",
    "deleteCriteriaExcept",
    "deleteRoundsExcept",
    "listDecisions",
    "insertDecision",
    "shortlistRecipient",
    "eventTitle",
    "listScores",
    "submitScore",
  ])
    repo[n] = vi.fn(async () => []);
  repo.listRounds.mockResolvedValue([round]);
  repo.shortlistRecipient.mockResolvedValue({ email: "p@x.com", full_name: "Pat" });
  repo.eventTitle.mockResolvedValue("Idol");
  mailer.send.mockReset();
  participants.getById.mockResolvedValue({
    id: 500,
    event_id: 10,
    category: "PARTICIPANT",
  });
  staff.assertEventStaff.mockResolvedValue("panelist");
  events.exists.mockResolvedValue(true);
});

it("lists rounds with the rubric parsed", async () => {
  const [r] = await svc.list(10);
  expect(r).toMatchObject({
    id: 20,
    mode: "OFFLINE",
    judgeScoringEnabled: true,
    audienceScoringEnabled: false,
    rubric: [{ id: 31, label: "Vocals", maxScore: 10 }],
  });
});

describe("score", () => {
  const body = { roundId: 20, criterionId: 31, score: 8 };

  it("records the scorer from the session", async () => {
    await svc.score(500, body, judge);
    expect(staff.assertEventStaff).toHaveBeenCalledWith(10, judge);
    expect(repo.submitScore).toHaveBeenCalledWith({
      roundId: 20,
      criterionId: 31,
      participantId: 500,
      score: 8,
      scoredBy: "7",
    });
  });

  it("refuses a score above the criterion's max", async () => {
    await expect(
      svc.score(500, { ...body, score: 11 }, judge),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: /out of 10/ });
    expect(repo.submitScore).not.toHaveBeenCalled();
  });

  it("refuses a criterion or round from elsewhere", async () => {
    await expect(
      svc.score(500, { ...body, criterionId: 99 }, judge),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      svc.score(500, { ...body, roundId: 21 }, judge),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(repo.submitScore).not.toHaveBeenCalled();
  });

  it("refuses non-staff", async () => {
    staff.assertEventStaff.mockRejectedValue(
      Object.assign(new Error("no"), { code: "FORBIDDEN" }),
    );
    await expect(svc.score(500, body, judge)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(repo.submitScore).not.toHaveBeenCalled();
  });

  it("refuses an Attendee registration", async () => {
    participants.getById.mockResolvedValue({
      id: 500,
      event_id: 10,
      category: "ATTENDEE",
    });
    await expect(svc.score(500, body, judge)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("decide", () => {
  it("records the decider; notify=false sends nothing", async () => {
    await svc.decide(
      500,
      { roundId: 20, status: "SHORTLISTED", notify: false },
      judge,
    );
    expect(repo.insertDecision).toHaveBeenCalledWith({
      roundId: 20,
      participantId: 500,
      status: "SHORTLISTED",
      decidedBy: "7",
    });
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("emails a shortlisted participant, naming the round without its number", async () => {
    repo.listRounds.mockResolvedValue([{ ...round, name: "Round 2: Finals" }]);
    await svc.decide(
      500,
      { roundId: 20, status: "SHORTLISTED", notify: true },
      judge,
    );
    const mail = mailer.send.mock.calls[0][0];
    expect(mail.to).toBe("p@x.com");
    expect(mail.subject).toBe("Congratulations! You've been nominated for the Finals");
    expect(mail.text).toBe(
      "Congratulations! You've been nominated for Finals at Idol. View: https://events.gcode.in/events/10",
    );
    expect(mail.html).toContain("Dear <strong>Pat</strong>");
  });

  it("never emails a rejection", async () => {
    await svc.decide(500, { roundId: 20, status: "REJECTED", notify: true }, judge);
    expect(repo.insertDecision).toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("keeps the decision when the email fails or there's no address", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mailer.send.mockRejectedValue(new Error("down"));
    await expect(
      svc.decide(500, { roundId: 20, status: "SHORTLISTED", notify: true }, judge),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();

    mailer.send.mockReset();
    repo.shortlistRecipient.mockResolvedValue({ email: null, full_name: "Pat" });
    await svc.decide(500, { roundId: 20, status: "SHORTLISTED", notify: true }, judge);
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("404s for an unknown registration", async () => {
    participants.getById.mockResolvedValue(null);
    await expect(
      svc.decide(500, { roundId: 20, status: "REJECTED", notify: true }, judge),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("replace", () => {
  const item = (over = {}) => ({
    id: null as number | null,
    name: "Audition",
    description: "",
    mode: "OFFLINE" as const,
    rubric: [] as { id: number | null; label: string; maxScore: number }[],
    shortlistCount: 0,
    startTime: "2026-12-01T10:00:00+05:30",
    endTime: null,
    sortOrder: 0,
    judgeWeight: 70,
    audienceWeight: 30,
    judgeScoringEnabled: "Y" as const,
    audienceScoringEnabled: "N" as const,
    ...over,
  });

  it("updates rounds and criteria with ids in place, inserts the rest", async () => {
    repo.updateRound.mockResolvedValue(true);
    repo.updateCriterion.mockResolvedValue(true);
    repo.insertCriterion.mockResolvedValue(99);
    repo.insertRound.mockResolvedValue(21);
    await replaceRounds(repo as never, 10, [
      item({
        id: 20,
        rubric: [
          { id: 31, label: "Vocals", maxScore: 10 },
          { id: null, label: "Stage", maxScore: 5 },
        ],
      }),
      item({ name: "Final", sortOrder: 1 }),
    ]);
    expect(repo.updateRound).toHaveBeenCalledWith(
      10,
      20,
      expect.objectContaining({
        name: "Audition",
        description: null,
        startTime: "2026-12-01T10:00:00+05:30",
        endTime: null,
      }),
    );
    expect(repo.updateCriterion).toHaveBeenCalledWith(20, 31, {
      sortOrder: 1,
      label: "Vocals",
      maxScore: 10,
    });
    expect(repo.insertCriterion).toHaveBeenCalledWith(20, {
      sortOrder: 2,
      label: "Stage",
      maxScore: 5,
    });
    expect(repo.deleteCriteriaExcept).toHaveBeenCalledWith(20, [31, 99]);
    expect(repo.insertRound).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ name: "Final", sortOrder: 1 }),
    );
    expect(repo.deleteCriteriaExcept).toHaveBeenCalledWith(21, []);
    expect(repo.deleteRoundsExcept).toHaveBeenCalledWith(10, [20, 21]);
  });

  it("inserts a round whose id belongs to another event", async () => {
    repo.updateRound.mockResolvedValue(false);
    repo.insertRound.mockResolvedValue(22);
    await replaceRounds(repo as never, 10, [item({ id: 999 })]);
    expect(repo.insertRound).toHaveBeenCalled();
    expect(repo.deleteRoundsExcept).toHaveBeenCalledWith(10, [22]);
  });

  it("an empty list deletes every round without history", async () => {
    await replaceRounds(repo as never, 10, []);
    expect(repo.deleteRoundsExcept).toHaveBeenCalledWith(10, []);
  });

  it("the route runs it in one transaction and returns the new list", async () => {
    repo.insertRound.mockResolvedValue(21);
    await expect(svc.replace(10, [item()])).resolves.toHaveLength(1);
    expect(repo.insertRound).toHaveBeenCalled();
  });
});

describe("round times", () => {
  it("keeps the offset, as the package stored it", () => {
    expect(toRoundTime("2026-12-01T10:00:00+05:30")).toBe("2026-12-01T10:00:00+05:30");
    expect(toRoundTime("2026-12-01T04:30:00.000Z")).toBe("2026-12-01T04:30:00+00:00");
    expect(toRoundTime("2026-12-01T10:00+05:30")).toBe("2026-12-01T10:00:00+05:30");
    expect(toRoundTime(null)).toBeNull();
  });

  it("rejects anything else as a bad request", () => {
    expect(() => toRoundTime("tomorrow")).toThrow(
      expect.objectContaining({ code: "BAD_REQUEST" }),
    );
  });
});

it("history lists check staff access first", async () => {
  staff.assertEventStaff.mockRejectedValue(
    Object.assign(new Error("no"), { code: "FORBIDDEN" }),
  );
  await expect(svc.scores(10, null, judge)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(svc.decisions(10, 20, judge)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(repo.listScores).not.toHaveBeenCalled();
  expect(repo.listDecisions).not.toHaveBeenCalled();
});
