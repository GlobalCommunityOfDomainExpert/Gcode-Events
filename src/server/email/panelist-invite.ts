import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import type { PanelistRole } from "@/server/modules/panelists/panelists.schemas";
import {
  BRAND,
  button,
  escapeHtml,
  paragraph,
  siteUrl,
  wrapLayout,
} from "./layout";

// Ported from GCODE_EMAIL_API.send_panelist_invite_email. The package only
// knew judges; the wording now follows the invite's role.

const ROLE_WORDING: Record<PanelistRole, { as: string; verb: string }> = {
  JUDGE: { as: "a judging panelist", verb: "judge" },
  MENTOR: { as: "a mentor", verb: "mentor at" },
  SPEAKER: { as: "a speaker", verb: "speak at" },
};

export function panelistInviteEmail(p: {
  to: string;
  panelistId: number;
  eventTitle: string;
  role: PanelistRole;
}): EmailMessage {
  const { as, verb } = ROLE_WORDING[p.role];
  const url = siteUrl(`/panelist-invites/${p.panelistId}`);
  const title = escapeHtml(p.eventTitle);
  const Verb = verb[0].toUpperCase() + verb.slice(1);

  const content = [
    paragraph("Dear there,", { color: "#222222" }),
    paragraph(
      `You&rsquo;ve been invited to join as ${as} for <strong style="color:#111111;">${title}</strong>, organized by
      ${BRAND}. Sign in (or create an account) with this email address, then
      use the link below to accept or decline.`,
    ),
    button(url, "Respond to Invite"),
    paragraph(
      "No particular account type is required &mdash; any GCODE account works.",
      { last: true },
    ),
  ].join("\n\n    ");

  return {
    to: p.to,
    subject: `You're invited to ${verb} ${p.eventTitle}`,
    text: `You've been invited to ${verb} ${p.eventTitle}. Respond: ${url}`,
    html: wrapLayout({
      pageTitle: "GCODE Panelist Invite",
      refLine: `Reference: ${p.eventTitle}`,
      heading: `You&rsquo;re Invited to ${Verb}<br/><span style="color:#cc0000;">${title}</span>`,
      content,
    }),
  };
}
