import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { BRAND, button, escapeHtml, paragraph, siteUrl, wrapLayout } from "./layout";

// Ported from GCODE_EMAIL_API.send_round_shortlist_email.

// "Round 2: Finals" → "Finals": the mail names the round, not its number.
export function roundDisplayName(name: string): string {
  return name.replace(/^Round\s+\d+\s*:\s*/i, "").trim();
}

export function roundShortlistEmail(p: {
  to: string;
  fullName: string | null;
  eventId: number;
  eventTitle: string;
  roundName: string;
}): EmailMessage {
  const round = roundDisplayName(p.roundName);
  const url = siteUrl(`/${p.eventId}`);
  const roundHtml = escapeHtml(round);
  const titleHtml = escapeHtml(p.eventTitle);

  const content = [
    paragraph(`Dear <strong>${escapeHtml(p.fullName || "there")}</strong>,`, {
      color: "#222222",
    }),
    paragraph(
      `Congratulations! You&rsquo;ve been nominated for <strong style="color:#111111;">${roundHtml}</strong> at
     <strong style="color:#111111;">${titleHtml}</strong>, organized by ${BRAND}.`,
    ),
    paragraph(
      "Get ready with your tracks &mdash; have your performance material prepped and ready to go ahead of the day.",
    ),
    button(url, "View Event"),
    paragraph(`Watch your inbox for further details on ${roundHtml}.`, {
      last: true,
    }),
  ].join("\n\n   ");

  return {
    to: p.to,
    subject: `Congratulations! You've been nominated for the ${round}`,
    text: `Congratulations! You've been nominated for ${round} at ${p.eventTitle}. View: ${url}`,
    html: wrapLayout({
      pageTitle: "GCODE Round Nomination",
      refLine: `Reference: ${p.eventTitle}`,
      heading: `Congratulations!<br/><span style="color:#cc0000;">You&rsquo;ve Been Nominated for the ${roundHtml}</span>`,
      content,
    }),
  };
}
