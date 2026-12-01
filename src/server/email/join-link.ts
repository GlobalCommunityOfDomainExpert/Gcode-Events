import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { BRAND, escapeHtml, paragraph, wrapLayout } from "./layout";

// Ported from GCODE_EMAIL_API.send_join_link_email: a guest's signed link
// into the live room (the link itself is signed by webinar.service.ts).

const FONT = "font-family:&quot;Segoe UI&quot;,Arial,sans-serif;";

const istFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", ...options });
const IST_DATE = istFormat({ day: "2-digit", month: "short", year: "numeric" });
const IST_TIME = istFormat({ hour: "2-digit", minute: "2-digit", hour12: false });

export function joinLinkEmail(p: {
  to: string;
  fullName: string | null;
  eventTitle: string;
  start: Date | null;
  joinUrl: string;
}): EmailMessage {
  const whenDate = p.start ? IST_DATE.format(p.start) : "TBA";
  const whenTime = p.start ? `${IST_TIME.format(p.start)} IST` : "";
  const title = escapeHtml(p.eventTitle);

  const content = `${paragraph(`Dear <strong>${escapeHtml(p.fullName || "there")}</strong>,`, { color: "#222222" })}
    ${paragraph(
      `Here is your personal link to join <strong style="color:#111111;">${title}</strong>,
      organized by ${BRAND}. You do not need an account &mdash;
      this link is your ticket.`,
    )}

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 24px;background:#0d0d0d;border-radius:10px;">
    <tr>
    <td style="padding:24px 26px;text-align:center;">
      <p style="margin:0 0 6px;font-size:17px;font-weight:800;color:#ffffff;${FONT}">${title}</p>
      <p style="margin:0;font-size:13px;color:#cccccc;${FONT}">${whenTime} &nbsp;|&nbsp; ${whenDate}</p>
    </td>
    </tr>
    </table>

    <div style="text-align:center;margin:0 0 28px;">
    <a href="${escapeHtml(p.joinUrl)}" style="display:inline-block;background:#cc0000;color:#ffffff;padding:16px 36px;font-size:16px;font-weight:700;text-decoration:none;border-radius:8px;${FONT}">
      Join the live session
    </a>
    </div>

    ${paragraph(
      `The room opens 15 minutes before the start. Open the link then, allow your camera and microphone if asked, and
      you will be let in.`,
    )}
    ${paragraph("This link is personal and works for one registration. Please do not share it.", { last: true })}`;

  return {
    to: p.to,
    subject: `Your link to join ${p.eventTitle}`,
    text:
      `Your link to join ${p.eventTitle} (${whenDate} ${whenTime}): ${p.joinUrl} . ` +
      "The room opens 15 minutes before the start. This link is personal; please do not share it.",
    html: wrapLayout({
      pageTitle: "GCODE Live Session Link",
      refLine: `Reference: ${p.eventTitle}, ${whenDate}`,
      heading: `Your Link To Join<br/><span style="color:#cc0000;">The Live Session</span>`,
      content,
    }),
  };
}
