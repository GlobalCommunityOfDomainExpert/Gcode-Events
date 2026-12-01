import "server-only";
import { AppError } from "@/server/http/errors";
import { enquiriesRepository as repo } from "./enquiries.repository";
import type { SubmitEnquiryBody } from "./enquiries.schemas";

// Ported from GCODE_EVENT_ENQUIRIES_API.submit_enquiry; error texts are the
// package's. Stored for follow-up, nothing is emailed.

const EMAIL_SHAPE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const PHONE_SHAPE = /^\+?[0-9]{7,15}$/;

export const enquiriesService = {
  async submit(eventId: number, body: SubmitEnquiryBody): Promise<void> {
    // The title is copied onto the row, so it survives a later rename.
    const eventTitle = await repo.findEventTitle(eventId);
    if (eventTitle === null) throw AppError.notFound("Event");

    const email = body.email.trim().toLowerCase();
    if (email.length > 320 || !EMAIL_SHAPE.test(email))
      throw AppError.badRequest("Enter a valid email address");

    // Optional; spaces, dashes and parens are stripped before the check.
    const phone = body.phone?.trim().replace(/[^0-9+]/g, "") || null;
    if (phone && !PHONE_SHAPE.test(phone))
      throw AppError.badRequest("Enter a valid phone number");

    await repo.insert({
      eventId,
      eventTitle,
      email,
      phone,
      message: body.message.trim().slice(0, 2000),
      topic: body.topic?.trim().slice(0, 60) || null,
      image: body.image ?? null,
    });
  },
};
