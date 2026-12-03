import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { ROLE_INFO, type TeamRole } from "@/lib/team";
import { button, escapeHtml, paragraph, siteUrl, wrapLayout } from "./layout";

// The invite to an event's team. The link is the only copy of the token (the
// database keeps its hash), so treat the mail as private to the recipient.
export function teamInviteEmail(p: {
  to: string;
  token: string;
  eventTitle: string;
  role: TeamRole;
}): EmailMessage {
  const url = siteUrl(`/partner/${p.token}`);
  const title = escapeHtml(p.eventTitle);
  const role = ROLE_INFO[p.role].label;

  const content = [
    paragraph("Hello,", { color: "#222222" }),
    paragraph(
      `You&rsquo;ve been added as <strong>${escapeHtml(role)}</strong> for
      <strong style="color:#111111;">${title}</strong>. Sign in (or create an account) with this email address, then
      open the link below.`,
    ),
    button(url, "Open Invite"),
    paragraph("This link is meant for you, so please don&rsquo;t forward it.", {
      last: true,
    }),
  ].join("\n\n    ");

  return {
    to: p.to,
    subject: `${role} invite: ${p.eventTitle}`,
    text: `You've been added as ${role} for ${p.eventTitle}. Open: ${url}`,
    html: wrapLayout({
      pageTitle: "GCODE Team Invite",
      refLine: `Reference: ${p.eventTitle}`,
      heading: `You&rsquo;re On The Team<br/><span style="color:#cc0000;">${title}</span>`,
      content,
    }),
  };
}
