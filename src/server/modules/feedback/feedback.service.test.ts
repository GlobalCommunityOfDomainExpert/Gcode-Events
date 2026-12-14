import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const { insert } = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("./feedback.repository", () => ({ feedbackRepository: { insert } }));
vi.mock("@/infrastructure/storage/oci-object-storage", () => ({
  isOwnMediaObjectUrl: (url: string) => url.startsWith("https://own/"),
}));

import { feedbackService } from "./feedback.service";
import { submitFeedbackSchema } from "./feedback.schemas";

const user = { userId: "123", role: "NONE", fullName: "Asha", email: "Asha@X.com" };

beforeEach(() => insert.mockReset());

describe("submitFeedbackSchema", () => {
  it("needs what they tried and what happened for a bug", () => {
    expect(submitFeedbackSchema.safeParse({ type: "BUG" }).success).toBe(false);
    expect(
      submitFeedbackSchema.safeParse({ type: "BUG", subject: "Register", details: "It broke" }).success,
    ).toBe(true);
  });
  it("needs only a line for an idea, only a message for general", () => {
    expect(submitFeedbackSchema.safeParse({ type: "IDEA", subject: "Reminders" }).success).toBe(true);
    expect(submitFeedbackSchema.safeParse({ type: "GENERAL", details: "Nice" }).success).toBe(true);
    expect(submitFeedbackSchema.safeParse({ type: "GENERAL" }).success).toBe(false);
  });
});

describe("feedbackService.submit", () => {
  it("saves the report against the signed-in user", async () => {
    await feedbackService.submit(
      { type: "BUG", subject: "Register", details: "It broke", screenshotUrl: "https://own/a.jpg" },
      user,
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "BUG", userId: "123", email: "asha@x.com", rating: null }),
    );
  });
  it("refuses a screenshot from another host", async () => {
    await expect(
      feedbackService.submit(
        { type: "BUG", subject: "Register", details: "It broke", screenshotUrl: "https://evil/a.jpg" },
        user,
      ),
    ).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });
  it("keeps a rating only for general feedback", async () => {
    await feedbackService.submit({ type: "IDEA", subject: "Reminders", rating: 5 }, user);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ rating: null }));
    await feedbackService.submit({ type: "GENERAL", details: "Nice", rating: 4 }, user);
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ rating: 4 }));
  });
});
