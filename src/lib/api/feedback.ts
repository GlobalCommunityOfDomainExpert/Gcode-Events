import { v1Request } from "./client";
import type { SubmitFeedbackBody } from "@/server/modules/feedback/feedback.schemas";

// A bug report, feature idea or general feedback from the account menu.
// A screenshot is uploaded first (uploadImage(file, "feedback")) and its URL
// passed as `screenshotUrl`.
export function submitFeedback(payload: SubmitFeedbackBody): Promise<void> {
  return v1Request("/feedback", { method: "POST", body: payload });
}
