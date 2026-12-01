import "server-only";
import type { EmailMessage } from "@/infrastructure/email";
import { BRAND, escapeHtml, paragraph, wrapLayout } from "./layout";

// Account mails, ported from GCODE_EMAIL_API.send_otp_email and
// send_reset_email.

const FONT = "font-family:&quot;Segoe UI&quot;,Arial,sans-serif;";

// Sign-up and guest-checkout email verification. Codes last 15 minutes.
export function otpEmail(p: { to: string; fullName: string; otp: string }): EmailMessage {
  const content = `${paragraph(`Hello <strong>${escapeHtml(p.fullName)}</strong>,`, { color: "#222222" })}
    ${paragraph(
      `Thank you for registering with ${BRAND}. Use the verification code
      below to complete your registration.`,
    )}

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 24px;background:#0d0d0d;border-radius:10px;">
    <tr>
    <td style="padding:32px;text-align:center;">
      <p style="margin:0 0 12px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#999999;font-family:Arial,sans-serif;">Your Verification Code</p>
      <span style="display:inline-block;font-size:34px;font-weight:800;letter-spacing:8px;color:#ffffff;background:#cc0000;padding:16px 32px;border-radius:8px;${FONT}">
        ${escapeHtml(p.otp)}
      </span>
    </td>
    </tr>
    </table>

    ${paragraph("This verification code will expire in <strong>15 minutes</strong>.")}
    ${paragraph("If you did not request this verification, you can safely ignore this email.", { last: true })}`;

  return {
    to: p.to,
    subject: "Verify your GCODE Account",
    text: `Your GCODE verification code is: ${p.otp}. Valid for 15 minutes.`,
    html: wrapLayout({
      pageTitle: "GCODE Verification",
      refLine: "Reference: Account Verification",
      heading: `Verify Your Email<br/><span style="color:#cc0000;">One-Time Passcode</span>`,
      content,
    }),
  };
}

// Reset links last 30 minutes and work once.
export function passwordResetEmail(p: {
  to: string;
  fullName: string;
  link: string;
}): EmailMessage {
  const content = `${paragraph(`Hello <strong>${escapeHtml(p.fullName)}</strong>,`, { color: "#222222" })}
    <p class="body-p" style="margin:0 0 24px;font-size:15px;color:#444444;line-height:1.85;${FONT}">
      We received a request to reset the password for your ${BRAND} account.
      Click the button below to choose a new password.
    </p>

    <div style="text-align:center;margin:0 0 28px;">
    <a href="${escapeHtml(p.link)}" style="display:inline-block;background:#cc0000;color:#ffffff;padding:16px 36px;font-size:16px;font-weight:700;text-decoration:none;border-radius:8px;${FONT}">
      Reset Password
    </a>
    </div>

    ${paragraph("This link will expire in <strong>30 minutes</strong> and can only be used once.")}
    ${paragraph(
      "If you did not request this, you can safely ignore this email &mdash; your password will not be changed.",
      { last: true },
    )}`;

  return {
    to: p.to,
    subject: "Reset your GCODE password",
    text: `Reset your GCODE password: ${p.link}. Valid for 30 minutes.`,
    html: wrapLayout({
      pageTitle: "GCODE Password Reset",
      refLine: "Reference: Password Reset Request",
      heading: `Reset Your Password<br/><span style="color:#cc0000;">Secure Account Access</span>`,
      content,
    }),
  };
}
