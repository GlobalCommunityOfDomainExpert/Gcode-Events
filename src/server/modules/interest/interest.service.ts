import "server-only";
import type { SessionUser } from "@/server/auth/session";
import { AppError } from "@/server/http/errors";
import { eventsRepository } from "@/server/modules/events/events.repository";
import { interestRepository as repo } from "./interest.repository";
import type { ExpressInterestBody } from "./interest.schemas";

// Ported from GCODE_EVENT_INTEREST_API.express_interest; error texts are the
// package's. Each write auto-commits on its own, as the package call did.

// The package's `LIKE '%_@_%.__%'`.
const EMAIL_SHAPE = /.@.+\..{2}/;
const PHONE_SHAPE = /^\+?[0-9]{7,15}$/;

export const interestService = {
  // One row per (event, email). A repeat is a no-op, except that a guest's
  // phone is refreshed (e.g. fixing a typo).
  async express(
    eventId: number,
    body: ExpressInterestBody,
    user: SessionUser | null,
  ): Promise<void> {
    if (!(await eventsRepository.exists(eventId)))
      throw AppError.notFound("Event");

    // Signed in: always the session's account, and no phone. (The ORDS
    // endpoint trusted a user_id from the body, so anyone could mark
    // interest for anyone.)
    if (user) {
      const email = await repo.findUserEmail(user.userId);
      if (!email) throw AppError.badRequest("User not found");
      await repo.insert({ eventId, email, phone: null, userId: user.userId });
      return;
    }

    if (!body.email) throw AppError.badRequest("Email is required.");
    const email = body.email.trim().toLowerCase();
    if (!EMAIL_SHAPE.test(email))
      throw AppError.badRequest("Valid email is required");

    // Format only, never OTP/SMS-verified. Spaces, dashes and parens are
    // stripped, so "+91 98765 43210" is stored as "+919876543210".
    const phone = body.phone?.trim().replace(/[^0-9+]/g, "") || null;
    if (phone && !PHONE_SHAPE.test(phone))
      throw AppError.badRequest("Valid phone number is required");

    if (!(await repo.hasVerifiedOtp(email)))
      throw AppError.badRequest("Email not verified or session expired");

    // A verified guest email may already belong to an account.
    const userId = await repo.findUserIdByEmail(email);
    const added = await repo.insert({ eventId, email, phone, userId });
    if (!added && phone) await repo.updatePhone(eventId, email, phone);
  },
};
