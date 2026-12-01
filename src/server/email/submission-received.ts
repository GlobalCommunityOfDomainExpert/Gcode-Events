import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { BRAND, button, escapeHtml, paragraph, wrapLayout } from "./layout";

// Ported from GCODE_EMAIL_API.send_submission_received_email. The button
// opens the submitted recording itself.

const FONT = "font-family:&quot;Segoe UI&quot;,Arial,sans-serif;";

export function submissionReceivedEmail(p: {
  to: string;
  fullName: string | null;
  participantId: number;
  eventTitle: string;
  audioUrl: string;
}): EmailMessage {
  const ref = `GCODE-S${p.participantId}`;
  const title = escapeHtml(p.eventTitle);
  const content = `${paragraph(`Dear <strong>${escapeHtml(p.fullName || "there")}</strong>,`, { color: "#222222" })}
    ${paragraph(
      `We&rsquo;ve received your submission for <strong style="color:#111111;">${title}</strong>, organized by
      ${BRAND}. Our team will review it, and if selected, we&rsquo;ll be in touch.`,
    )}

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 24px;background:#0d0d0d;border-radius:10px;">
    <tr>
    <td style="padding:26px;text-align:center;">
      <p style="margin:0 0 6px;font-size:15px;font-weight:700;color:#2ecc71;${FONT}">&#10003; Submission received</p>
      <p style="margin:0;font-size:12px;letter-spacing:1px;color:#999999;font-family:Arial,sans-serif;">
        SUBMISSION ID <strong style="color:#ffffff;letter-spacing:1.5px;">${ref}</strong>
      </p>
      <p style="margin:12px 0 0;font-size:17px;font-weight:800;color:#ffffff;${FONT}">${title}</p>
    </td>
    </tr>
    </table>

    ${button(p.audioUrl, "View Submission")}`;

  return {
    to: p.to,
    subject: `We've received your submission — ${p.eventTitle}`,
    text: `We've received your submission for ${p.eventTitle}. View it: ${p.audioUrl}`,
    html: wrapLayout({
      pageTitle: "GCODE Submission Received",
      refLine: `Reference: ${p.eventTitle}`,
      heading: `Submission Received<br/><span style="color:#cc0000;">We&rsquo;ll Be In Touch</span>`,
      content,
    }),
  };
}
