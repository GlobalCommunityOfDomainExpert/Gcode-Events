import { route } from "@/server/http/handler";
import { portalIdParamsSchema } from "@/server/modules/portal/portal.schemas";
import { teamService } from "@/server/modules/portal/team.service";

// POST /api/v1/team/:id/resend returns { data: { token, emailed } }
export const POST = route(
  { params: portalIdParamsSchema },
  async ({ params, user }) => teamService.resend(params.id, user.userId),
);
