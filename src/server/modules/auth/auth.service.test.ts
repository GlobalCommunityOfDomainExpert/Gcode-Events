import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);

vi.mock("./auth.repository", () => ({
  getAuthRepository: async () => repo,
  inAuthTransaction: async (work: (r: unknown) => unknown) => work(repo),
}));
const mailer = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/infrastructure/email", () => ({ getMailer: async () => mailer }));

const { authService } = await import("./auth.service");

const rejects = (p: Promise<unknown>, code: string) =>
  expect(p).rejects.toMatchObject({ code });

beforeEach(() => {
  for (const n of ["findUserById", "upsertPendingGuest", "markPendingVerified"])
    repo[n] = vi.fn(async () => null);
  mailer.send.mockReset();
});

describe("sendGuestOtp", () => {
  it("emails a 6-character upper-case alphanumeric code", async () => {
    await authService.sendGuestOtp({ email: "a@x.com", fullName: "Ada" });
    const { otp } = repo.upsertPendingGuest.mock.calls[0][0];
    expect(otp).toMatch(/^[A-Z0-9]{6}$/);
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: "a@x.com" }),
    );
  });

  it("reports a failed email as UNAVAILABLE (and the transaction rolls back)", async () => {
    mailer.send.mockRejectedValue(new Error("smtp down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await rejects(authService.sendGuestOtp({ email: "a@x.com" }), "UNAVAILABLE");
  });
});

describe("verifyOtp", () => {
  it("rejects a wrong or expired code", async () => {
    repo.markPendingVerified.mockResolvedValue(false);
    await rejects(
      authService.verifyOtp({ email: "a@x.com", code: "ZZZZZZ" }),
      "BAD_REQUEST",
    );
  });
});
