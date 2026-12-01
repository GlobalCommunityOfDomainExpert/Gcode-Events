import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { BRAND, escapeHtml, paragraph, siteUrl, wrapLayout } from "./layout";

// Ported from GCODE_EMAIL_API.send_confirmation_email. One change: the date
// and time are shown in IST. (The package printed the stored UTC wall clock
// and labelled it IST.)

const FONT = "font-family:&quot;Segoe UI&quot;,Arial,sans-serif;";

const istFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", ...options });
const IST_DATE = istFormat({ day: "2-digit", month: "short", year: "numeric" });
const IST_TIME = istFormat({ hour: "2-digit", minute: "2-digit", hour12: false });

export function registrationConfirmedEmail(p: {
  to: string;
  fullName: string | null;
  eventId: number;
  participantId: number;
  eventTitle: string;
  startDate: Date | null;
  where: string | null;
  passLabel: string;
  quantity: number;
  // Price of one ticket of this category; null when the event has none.
  unitPrice: number | null;
}): EmailMessage {
  const bookingRef = `GCODE-P${p.participantId}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
    `GCODE-PARTICIPANT-${p.participantId}`,
  )}`;
  const ticketUrl = siteUrl(`/${p.eventId}/registered?pid=${p.participantId}`);
  const whenDate = p.startDate ? IST_DATE.format(p.startDate) : "TBA";
  const whenTime = p.startDate ? `${IST_TIME.format(p.startDate)} IST` : "";
  const amount =
    p.unitPrice === null ? "N/A" : `₹${(p.unitPrice * p.quantity).toFixed(2)}`;
  const title = escapeHtml(p.eventTitle);

  const content = `${paragraph(`Dear <strong>${escapeHtml(p.fullName || "there")}</strong>,`, { color: "#222222" })}
    ${paragraph(
      `Thank you for participating in <strong style="color:#111111;">${title}</strong>, organized by
      ${BRAND}. Your registration is confirmed. Please find your
      entry ticket QR code below &mdash; present it at the venue for a quick and seamless check-in.`,
    )}

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 24px;background:#0d0d0d;border-radius:10px;">
    <tr>
    <td style="padding:26px 26px 6px;text-align:center;">
    <p style="margin:0 0 6px;font-size:15px;font-weight:700;color:#2ecc71;${FONT}">Your booking is confirmed!</p>
    <p style="margin:0;font-size:12px;letter-spacing:1px;color:#999999;font-family:Arial,sans-serif;">
      BOOKING ID <strong style="color:#ffffff;letter-spacing:1.5px;">${bookingRef}</strong>
    </p>
    </td>
    </tr>
    <tr>
    <td style="padding:18px 26px 6px;">
    <p style="margin:0 0 6px;font-size:17px;font-weight:800;color:#ffffff;${FONT}">${title}</p>
    <p style="margin:0 0 4px;font-size:13px;color:#cccccc;${FONT}">${whenTime} &nbsp;|&nbsp; ${whenDate}</p>
    <p style="margin:0;font-size:12px;color:#999999;${FONT}">${escapeHtml(p.where || "Venue TBA")}</p>
    </td>
    </tr>
    <tr>
    <td style="padding:18px 0;">
    <table width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
    <td width="16" style="line-height:0;font-size:0;"><div style="width:16px;height:16px;background:#ffffff;border-radius:0 16px 16px 0;"></div></td>
    <td style="border-top:2px dashed #333333;"></td>
    <td width="16" style="line-height:0;font-size:0;"><div style="width:16px;height:16px;background:#ffffff;border-radius:16px 0 0 16px;"></div></td>
    </tr>
    </table>
    </td>
    </tr>
    <tr>
    <td style="padding:6px 26px 28px;text-align:center;">
    <img src="${escapeHtml(qrUrl)}" alt="Ticket QR Code" width="170" class="qr-img"
         style="display:block;margin:0 auto 12px;width:170px;height:170px;background:#ffffff;padding:10px;border-radius:6px;" />
    <p style="margin:0;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#777777;font-family:Arial,sans-serif;">Scan this QR at entry</p>
    </td>
    </tr>
    </table>

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 24px;">
    <tr>
    <td style="border-left:4px solid #cc0000;padding-left:16px;">
    <p style="margin:0 0 10px;font-size:14px;font-weight:700;color:#111111;${FONT}">Order Summary</p>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#444444;${FONT}">
    <tr><td style="padding:2px 0;">Ticket Type</td><td style="padding:2px 0;" align="right">${escapeHtml(p.passLabel)}</td></tr>
    <tr><td style="padding:2px 0;">Quantity</td><td style="padding:2px 0;" align="right">${p.quantity}</td></tr>
    <tr>
    <td style="padding-top:8px;border-top:1px dashed #dddddd;font-weight:700;color:#111111;">Amount Paid</td>
    <td style="padding-top:8px;border-top:1px dashed #dddddd;font-weight:700;color:#111111;" align="right">${amount}</td>
    </tr>
    </table>
    </td>
    </tr>
    </table>

    ${paragraph("Please keep this ticket handy on your phone or as a printout. Entry will be validated by scanning the QR code above.")}
    ${paragraph(
      `For more details you may visit <a href="${escapeHtml(ticketUrl)}">your ticket page</a>. We look forward to seeing you there!`,
      { last: true },
    )}`;

  return {
    to: p.to,
    subject: `You're registered for ${p.eventTitle}`,
    text: `You're registered for ${p.eventTitle}. Booking reference: ${bookingRef}. View your ticket: ${ticketUrl}`,
    html: wrapLayout({
      pageTitle: "GCODE Booking Confirmation",
      refLine: `Reference: ${p.eventTitle}, ${whenDate}`,
      heading: `Thank You for Registering<br/><span style="color:#cc0000;">Here Is Your Event Ticket</span>`,
      content,
    }),
  };
}
