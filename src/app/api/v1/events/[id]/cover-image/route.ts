import { route } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { eventsWriteService } from "@/server/modules/events/events.write.service";
import { noContent } from "@/server/http/responses";
import { assertManages } from "@/server/modules/portal/portal.access";

// PUT /api/v1/events/:id/cover-image — raw image bytes as the body. Stored in
// OCI Object Storage as <id>/cover.<ext>; the event keeps the URL. → 204
// (There's no GET: pages load the image straight from the bucket URL.)
export const PUT = route(
  { params: eventIdParamsSchema },
  async ({ params, req, user }) => {
    await assertManages(user, params.id);

    // Refuse oversized uploads before reading them into memory.
    if (Number(req.headers.get("content-length") ?? 0) > 4 * 1024 * 1024) {
      throw AppError.badRequest("Cover images must be 4 MB or smaller");
    }
    const bytes = Buffer.from(await req.arrayBuffer());
    await eventsWriteService.uploadCover(params.id, bytes);
    return noContent();
  },
);
