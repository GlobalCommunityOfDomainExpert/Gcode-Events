import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_FEEDBACK (docs/sql/feedback/01_feedback.sql).

export interface FeedbackRow {
  type: string;
  userId: string;
  email: string | null;
  fullName: string | null;
  subject: string | null;
  details: string | null;
  expected: string | null;
  rating: number | null;
  screenshotUrl: string | null;
  pageUrl: string | null;
  userAgent: string | null;
  viewport: string | null;
}

export function createFeedbackRepository(source: DbSource = standalone) {
  return {
    async insert(input: FeedbackRow): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_feedback
           (feedback_type, user_id, email, full_name, subject, details, expected,
            rating, screenshot_url, page_url, user_agent, viewport)
         VALUES
           (:type, TO_NUMBER(:userId), :email, :fullName, :subject, :details, :expected,
            :rating, :screenshotUrl, :pageUrl, :userAgent, :viewport)`,
        { ...input },
      );
    },
  };
}

export const feedbackRepository = createFeedbackRepository();
