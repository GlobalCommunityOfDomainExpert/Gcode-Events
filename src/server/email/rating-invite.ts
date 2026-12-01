import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { button, escapeHtml, paragraph, siteUrl, wrapLayout } from "./layout";

// Ported from GCODE_EMAIL_API.send_rating_invite_email. The link carries the
// attendee's registration id (the same bearer-link model as ?pid=).
export function ratingInviteEmail(p: {
  to: string;
  fullName: string | null;
  eventId: number;
  eventTitle: string;
  attendeeId: number;
}): EmailMessage {
  const url = siteUrl(`/${p.eventId}/rate?aid=${p.attendeeId}`);
  const content = [
    paragraph(`Dear <strong>${escapeHtml(p.fullName || "there")}</strong>,`, {
      color: "#222222",
    }),
    paragraph(
      `<strong style="color:#111111;">${escapeHtml(p.eventTitle)}</strong> is live! Use the link below to rate each
      performance as it happens &mdash; this link is uniquely yours, so keep it private.`,
    ),
    button(url, "Open Live Rating"),
    paragraph(
      "Keep this page open during the event &mdash; it updates live as the organizer moves through each performance.",
      { last: true },
    ),
  ].join("\n\n    ");

  return {
    to: p.to,
    subject: `Rate the performances live — ${p.eventTitle}`,
    text: `Rate live performances for ${p.eventTitle}: ${url}`,
    html: wrapLayout({
      pageTitle: "GCODE Live Rating",
      refLine: `Reference: ${p.eventTitle}`,
      heading: `Rate The Performances<br/><span style="color:#cc0000;">Live, As They Happen</span>`,
      content,
    }),
  };
}
