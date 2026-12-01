import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseError } from "@/infrastructure/database/errors";
import type { SessionUser } from "@/server/auth/session";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const events = vi.hoisted(() => ({ exists: vi.fn() }));

vi.mock("./coupons.repository", () => ({ couponsRepository: repo }));
vi.mock("@/server/modules/events/events.repository", () => ({
  eventsRepository: events,
}));

const { couponsService: svc } = await import("./coupons.service");
const { istDayToUtcStamp, toCoupon } = await import("./coupons.mapper");

const admin: SessionUser = {
  userId: "116215352382004518615120842979506038939",
  role: "ADMIN",
  fullName: "Ada",
  email: "ada@x.com",
};

beforeEach(() => {
  for (const n of [
    "listByEvent",
    "getEventId",
    "create",
    "deactivate",
    "findUserEmail",
    "findForCheck",
    "hasRedeemed",
    "unitPrice",
  ])
    repo[n] = vi.fn(async () => null);
  repo.create.mockResolvedValue(7);
  repo.getEventId.mockResolvedValue(10);
  repo.findUserEmail.mockResolvedValue("ada@x.com");
  repo.hasRedeemed.mockResolvedValue(false);
  repo.unitPrice.mockResolvedValue(100);
  events.exists.mockResolvedValue(true);
});

describe("IST day dates", () => {
  it("stores a start day as its IST midnight in UTC", () => {
    expect(istDayToUtcStamp("2026-10-23")).toBe("2026-10-22T18:30:00");
  });

  it("stores an end day as the start of the next IST day", () => {
    expect(istDayToUtcStamp("2026-10-23", true)).toBe("2026-10-23T18:30:00");
    expect(istDayToUtcStamp("2026-12-31", true)).toBe("2026-12-31T18:30:00");
  });

  const row = (validFrom: string | null, validTo: string | null) => ({
    id: 1,
    event_id: 10,
    code: "X",
    discount_type: "PERCENT",
    discount_value: 10,
    max_redemptions: null,
    redemption_count: 0,
    valid_from: validFrom ? new Date(validFrom) : null,
    valid_to: validTo ? new Date(validTo) : null,
    is_active: 1,
    created_on: new Date("2026-10-01T00:00:00Z"),
    computed_status: "ACTIVE",
  });

  it("reads back the days that were stored", () => {
    const c = toCoupon(
      row("2026-10-22T18:30:00Z", "2026-10-24T18:30:00Z"), // 23rd → 24th
    );
    expect([c.validFrom, c.validTo]).toEqual(["2026-10-23", "2026-10-24"]);
  });

  it("reads older midnight-UTC rows as the day the organizer picked", () => {
    const c = toCoupon(row("2026-10-23T00:00:00Z", "2026-10-24T00:00:00Z"));
    expect([c.validFrom, c.validTo]).toEqual(["2026-10-23", "2026-10-24"]);
  });
});

describe("create", () => {
  const body = {
    code: "EARLY10",
    discountType: "PERCENT" as const,
    discountValue: 10,
    validFrom: "2026-10-23",
    validTo: "2026-10-24",
  };

  it("records the creator from the session and converts dates", async () => {
    await expect(
      svc.create(10, { ...body, code: "early10" }, admin),
    ).resolves.toEqual({ id: 7 });
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "EARLY10",
        discountType: "PERCENT",
        createdBy: admin.userId,
        validFrom: "2026-10-22T18:30:00",
        validTo: "2026-10-24T18:30:00",
        maxRedemptions: null,
      }),
    );
  });

  it("turns a duplicate code into a 409 naming the code", async () => {
    repo.create.mockRejectedValue(
      new DatabaseError("ORA-00001", "UNIQUE_VIOLATION"),
    );
    await expect(svc.create(10, body, admin)).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("EARLY10"),
    });
  });

  it("404s for an unknown event", async () => {
    events.exists.mockResolvedValue(false);
    await expect(svc.create(10, body, admin)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(repo.create).not.toHaveBeenCalled();
  });
});

it("deactivate 404s for an unknown coupon", async () => {
  repo.getEventId.mockResolvedValue(null);
  await expect(svc.deactivate(5)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(repo.deactivate).not.toHaveBeenCalled();
});

describe("quote", () => {
  const coupon = (over = {}) => ({
    id: 3,
    discount_type: "FIXED",
    discount_value: 50,
    is_active: 1,
    not_yet_valid: 0,
    expired: 0,
    max_redemptions: null,
    redemption_count: 0,
    ...over,
  });
  const body = { code: "x", quantity: 2, category: "ATTENDEE" as const };

  beforeEach(() => {
    repo.findForCheck.mockResolvedValue(coupon());
  });

  it("prices for the signed-in account, ignoring a body email", async () => {
    await expect(
      svc.quote(10, { ...body, email: "other@x.com" }, admin),
    ).resolves.toEqual({
      couponId: 3,
      discountType: "FIXED",
      discountValue: 50,
      originalAmount: 200,
      finalAmount: 150,
    });
    expect(repo.findUserEmail).toHaveBeenCalledWith(admin.userId);
    expect(repo.findForCheck).toHaveBeenCalledWith(10, "X");
    expect(repo.hasRedeemed).toHaveBeenCalledWith(3, "ada@x.com");
    expect(repo.unitPrice).toHaveBeenCalledWith(10, "ATTENDEE");
  });

  it("needs an email from a guest", async () => {
    await expect(svc.quote(10, body, null)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Enter your email to apply a coupon.",
    });
    await svc.quote(10, { ...body, email: "g@x.com" }, null);
    expect(repo.hasRedeemed).toHaveBeenCalledWith(3, "g@x.com");
    expect(repo.findUserEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["NOT_FOUND", null, "This coupon code isn't valid for this event."],
    ["INACTIVE", { is_active: 0 }, "This coupon is no longer active."],
    ["NOT_YET_VALID", { not_yet_valid: 1 }, "This coupon isn't active yet."],
    ["EXPIRED", { expired: 1 }, "This coupon has expired."],
    [
      "EXHAUSTED",
      { max_redemptions: 5, redemption_count: 5 },
      "This coupon has been fully redeemed.",
    ],
  ])("rejects %s", async (reason, over, message) => {
    repo.findForCheck.mockResolvedValue(over === null ? null : coupon(over));
    await expect(svc.quote(10, body, admin)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
      details: { reason },
    });
  });

  it("checks in the package's order: inactive beats expired", async () => {
    repo.findForCheck.mockResolvedValue(coupon({ is_active: 0, expired: 1 }));
    await expect(svc.quote(10, body, admin)).rejects.toMatchObject({
      details: { reason: "INACTIVE" },
    });
  });

  it("rejects a coupon this email already used", async () => {
    repo.hasRedeemed.mockResolvedValue(true);
    await expect(svc.quote(10, body, admin)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "You've already used this coupon.",
      details: { reason: "ALREADY_USED" },
    });
    expect(repo.unitPrice).not.toHaveBeenCalled();
  });

  it("applies a percent discount without float noise", async () => {
    repo.unitPrice.mockResolvedValue(999);
    repo.findForCheck.mockResolvedValue(
      coupon({ discount_type: "PERCENT", discount_value: 15 }),
    );
    await expect(
      svc.quote(10, { ...body, quantity: 1 }, admin),
    ).resolves.toMatchObject({ originalAmount: 999, finalAmount: 849.15 });
  });

  it("keeps real fractions of a paisa, as Oracle does", async () => {
    repo.unitPrice.mockResolvedValue(999);
    repo.findForCheck.mockResolvedValue(
      coupon({ discount_type: "PERCENT", discount_value: 12.5 }),
    );
    await expect(
      svc.quote(10, { ...body, quantity: 1 }, admin),
    ).resolves.toMatchObject({ finalAmount: 874.125 });
  });

  it("never goes below zero, and treats an unset price as free", async () => {
    repo.findForCheck.mockResolvedValue(coupon({ discount_value: 500 }));
    await expect(svc.quote(10, body, admin)).resolves.toMatchObject({
      originalAmount: 200,
      finalAmount: 0,
    });
    repo.unitPrice.mockResolvedValue(null);
    await expect(svc.quote(10, body, admin)).resolves.toMatchObject({
      originalAmount: 0,
      finalAmount: 0,
    });
  });

  it("prices participants by category", async () => {
    await svc.quote(10, { ...body, category: "PARTICIPANT" }, admin);
    expect(repo.unitPrice).toHaveBeenCalledWith(10, "PARTICIPANT");
  });
});
