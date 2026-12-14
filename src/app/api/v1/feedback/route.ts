import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { noContent } from "@/server/http/responses";
import { submitFeedbackSchema } from "@/server/modules/feedback/feedback.schemas";
import { feedbackService } from "@/server/modules/feedback/feedback.service";

// POST /api/v1/feedback → 204 (signed in)
// A bug report, feature idea or general feedback from the account menu.
export const POST = route(
  {
    body: submitFeedbackSchema,
    rateLimit: [perIp("feedback", 10, 60 * 60)],
  },
  async ({ body, user }) => {
    await feedbackService.submit(body, user);
    return noContent();
  },
);
