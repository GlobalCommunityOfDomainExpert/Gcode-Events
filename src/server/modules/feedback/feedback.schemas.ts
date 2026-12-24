import { z } from "zod";

// API contract for in-app feedback (the account menu's "Send feedback").
// Shared with src/lib/api/feedback.ts.
//
// Field use by type:
//   BUG      subject = what they were trying to do, details = what happened
//            instead, expected = what they expected, screenshot optional
//   IDEA     subject = the idea in a line, details = more about it (optional)
//   GENERAL  details = the message, rating = 1-5 stars (optional)
// The page URL, browser and screen size ride along automatically.

export const FEEDBACK_TYPES = ["BUG", "IDEA", "GENERAL"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined);

export const submitFeedbackSchema = z
  .object({
    type: z.enum(FEEDBACK_TYPES),
    subject: optionalText(200),
    details: optionalText(4000),
    expected: optionalText(2000),
    rating: z.number().int().min(1).max(5).optional(),
    // An image this app uploaded (POST /api/v1/uploads/image?kind=feedback).
    screenshotUrl: z.url().max(1000).optional(),
    pageUrl: optionalText(1000),
    userAgent: optionalText(500),
    viewport: optionalText(30),
  })
  .superRefine((body, ctx) => {
    const need = (field: "subject" | "details", message: string, min: number) => {
      if ((body[field]?.length ?? 0) < min) {
        ctx.addIssue({ code: "custom", path: [field], message });
      }
    };
    if (body.type === "BUG") {
      need("subject", "Tell us what you were trying to do.", 3);
      need("details", "Tell us what happened instead.", 5);
    } else if (body.type === "IDEA") {
      need("subject", "Describe your idea in a line.", 3);
    } else {
      need("details", "Write a few words of feedback.", 3);
    }
  });

export type SubmitFeedbackBody = z.input<typeof submitFeedbackSchema>;
