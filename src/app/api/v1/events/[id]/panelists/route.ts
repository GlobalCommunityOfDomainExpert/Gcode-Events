import { route } from "@/server/http/handler";
import { created } from "@/server/http/responses";
import { eventIdParamsSchema } from "@/server/modules/events/events.schemas";
import { invitePanelistSchema } from "@/server/modules/panelists/panelists.schemas";
import { panelistsService } from "@/server/modules/panelists/panelists.service";
import { assertManages } from "@/server/modules/portal/portal.access";

// GET /api/v1/events/:id/panelists → { data: Panelist[] } (admin)
export const GET = route(
  { params: eventIdParamsSchema },
  async ({ params, user }) => {
    await assertManages(user, params.id);
    return panelistsService.list(params.id);
  },
);

// POST /api/v1/events/:id/panelists { email } → 201 { data: { id } }
// (admin). Emails the invite link.
export const POST = route(
  { params: eventIdParamsSchema, body: invitePanelistSchema },
  async ({ params, body, user }) => {
    await assertManages(user, params.id);
    return created(
      await panelistsService.invite(
        params.id,
        body.email,
        user,
        body.role || body.note
          ? { role: body.role, note: body.note }
          : undefined,
      ),
    );
  },
);
