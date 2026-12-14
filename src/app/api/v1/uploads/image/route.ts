import { z } from "zod";
import { route } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { uploadImageObject } from "@/infrastructure/storage/oci-object-storage";
import { sniffImage } from "@/lib/uploads/image-type";
import { isAdmin } from "@/server/auth/session";
import { portalRepository } from "@/server/modules/portal/portal.repository";

// Vercel caps a function request body at ~4.5 MB; the browser downscales
// first (lib/api/uploads.ts), so real uploads are far below this.
const MAX_BYTES = 4 * 1024 * 1024;

const FOLDERS = {
  gallery: "gallery",
  logo: "partner-logos",
  feedback: "feedback",
} as const;

const querySchema = z.object({ kind: z.enum(["gallery", "logo", "feedback"]) });

// POST /api/v1/uploads/image?kind=gallery|logo|feedback — raw image bytes as
// the body. Organizer gallery photos and partner logos (organizers only) and
// bug-report screenshots (any signed-in user) go to OCI Object Storage.
// → { data: { url } }
export const POST = route(
  { query: querySchema },
  async ({ query, req, user }) => {
    // No event yet to check against, so: admins and event organizers.
    if (
      query.kind !== "feedback" &&
      !isAdmin(user) &&
      (await portalRepository.managedEventIds(user.userId)).length === 0
    )
      throw AppError.forbidden();
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES)
      throw AppError.badRequest("Image is too large");
    const body = Buffer.from(await req.arrayBuffer());
    if (body.length === 0) throw AppError.badRequest("Empty file");
    if (body.length > MAX_BYTES)
      throw AppError.badRequest("Image is too large");

    // The bytes decide the type, not the declared Content-Type.
    const image = sniffImage(body);
    if (!image)
      throw AppError.badRequest(
        "Only PNG, JPEG, WebP or GIF images can be uploaded.",
      );

    const url = await uploadImageObject(
      FOLDERS[query.kind],
      image.extension,
      body,
      image.mime,
    );
    return { url };
  },
);
