import "server-only";
import { AppError } from "@/server/http/errors";
import type { SessionUser } from "@/server/auth/session";
import { isOwnMediaObjectUrl } from "@/infrastructure/storage/oci-object-storage";
import { feedbackRepository as repo } from "./feedback.repository";
import type { SubmitFeedbackBody } from "./feedback.schemas";

export const feedbackService = {
  async submit(body: SubmitFeedbackBody, user: SessionUser): Promise<void> {
    // Only images this app put in its own bucket; never a link to elsewhere.
    if (body.screenshotUrl && !isOwnMediaObjectUrl(body.screenshotUrl)) {
      throw AppError.badRequest("That screenshot wasn't uploaded here.");
    }
    await repo.insert({
      type: body.type,
      userId: user.userId,
      email: user.email?.toLowerCase() ?? null,
      fullName: user.fullName || null,
      subject: body.subject ?? null,
      details: body.details ?? null,
      expected: body.expected ?? null,
      // Only general feedback carries a rating.
      rating: body.type === "GENERAL" ? (body.rating ?? null) : null,
      screenshotUrl: body.screenshotUrl ?? null,
      pageUrl: body.pageUrl ?? null,
      userAgent: body.userAgent ?? null,
      viewport: body.viewport ?? null,
    });
  },
};
