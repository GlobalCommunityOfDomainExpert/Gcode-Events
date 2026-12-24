import { beforeEach, expect, it, vi } from "vitest";
import type { SessionUser } from "@/server/auth/session";

const repo = vi.hoisted(() => ({
  findUserEmail: vi.fn(),
  findUserIdByEmail: vi.fn(),
  hasVerifiedOtp: vi.fn(),
  insert: vi.fn(),
  updatePhone: vi.fn(),
}));
const events = vi.hoisted(() => ({ exists: vi.fn() }));

vi.mock("./interest.repository", () => ({ interestRepository: repo }));
vi.mock("@/server/modules/events/events.repository", () => ({
  eventsRepository: events,
}));

const { interestService: svc } = await import("./interest.service");

const user: SessionUser = {
  userId: "116215352382004518615120842979506038939",
  role: "EXPERT",
  fullName: "Jo",
  email: "jo@x.com",
};

beforeEach(() => {
  vi.clearAllMocks();
  events.exists.mockResolvedValue(true);
  repo.findUserEmail.mockResolvedValue("jo@x.com");
  repo.findUserIdByEmail.mockResolvedValue(null);
  repo.hasVerifiedOtp.mockResolvedValue(true);
  repo.insert.mockResolvedValue(true);
});

it("404s for an unknown event", async () => {
  events.exists.mockResolvedValue(false);
  await expect(svc.express(10, {}, user)).rejects.toMatchObject({
    code: "NOT_FOUND",
    message: "Event not found",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("signed in: uses the session's account, its email and no phone", async () => {
  await svc.express(10, { email: "someone@else.com", phone: "+911234567" }, user);
  expect(repo.findUserEmail).toHaveBeenCalledWith(user.userId);
  expect(repo.insert).toHaveBeenCalledWith({
    eventId: 10,
    email: "jo@x.com",
    phone: null,
    userId: user.userId,
  });
  expect(repo.hasVerifiedOtp).not.toHaveBeenCalled();
});

it("signed in: a repeat is a no-op", async () => {
  repo.insert.mockResolvedValue(false);
  await svc.express(10, {}, user);
  expect(repo.updatePhone).not.toHaveBeenCalled();
});

it("signed in: an account that no longer exists is a 400", async () => {
  repo.findUserEmail.mockResolvedValue(null);
  await expect(svc.express(10, {}, user)).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "User not found",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("guest without an email is a 400", async () => {
  await expect(svc.express(10, {}, null)).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Email is required.",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("guest: rejects an email the package's LIKE pattern would", async () => {
  await expect(
    svc.express(10, { email: "a@b.c" }, null),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Valid email is required",
  });
});

it("guest: lower-cases and trims the email, phone optional", async () => {
  await svc.express(10, { email: "  G@X.com " }, null);
  expect(repo.hasVerifiedOtp).toHaveBeenCalledWith("g@x.com");
  expect(repo.insert).toHaveBeenCalledWith({
    eventId: 10,
    email: "g@x.com",
    phone: null,
    userId: null,
  });
});

it("guest: strips spaces, dashes and parens from the phone", async () => {
  await svc.express(10, { email: "g@x.com", phone: "+91 (98765) 43-210" }, null);
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({ phone: "+919876543210" }),
  );
});

it("guest: a phone that only strips to nothing counts as no phone", async () => {
  await svc.express(10, { email: "g@x.com", phone: " - " }, null);
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({ phone: null }),
  );
});

it("guest: rejects a malformed phone", async () => {
  await expect(
    svc.express(10, { email: "g@x.com", phone: "12345" }, null),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Valid phone number is required",
  });
  expect(repo.hasVerifiedOtp).not.toHaveBeenCalled();
});

it("guest: needs a verified, unexpired OTP", async () => {
  repo.hasVerifiedOtp.mockResolvedValue(false);
  await expect(
    svc.express(10, { email: "g@x.com" }, null),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Email not verified or session expired",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("guest: links the row to an existing account with that email", async () => {
  repo.findUserIdByEmail.mockResolvedValue("123456789012345678901234567890");
  await svc.express(10, { email: "g@x.com" }, null);
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({ userId: "123456789012345678901234567890" }),
  );
});

it("guest: a repeat with a phone refreshes it", async () => {
  repo.insert.mockResolvedValue(false);
  await svc.express(10, { email: "g@x.com", phone: "+919876543210" }, null);
  expect(repo.updatePhone).toHaveBeenCalledWith(10, "g@x.com", "+919876543210");
});

it("guest: a repeat without a phone changes nothing", async () => {
  repo.insert.mockResolvedValue(false);
  await svc.express(10, { email: "g@x.com" }, null);
  expect(repo.updatePhone).not.toHaveBeenCalled();
});
