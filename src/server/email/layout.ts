import "server-only";
import { BASE_PATH } from "@/lib/base-path";

// The shared GCODE mail layout (header, accent bar, signature, footer),
// ported from GCODE_EMAIL_API.wrap_layout. Only the heading and the content
// block differ between mails. Values interpolated into HTML must go through
// escapeHtml; `heading` and `content` are trusted markup.

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Links in mail point at the public site, base path included
// (https://events.gcode.in/events). PUBLIC_BASE_URL overrides it, also with
// the base path (e.g. https://uat.gcode.in/events). `path` is an in-app path.
export function siteUrl(path: string): string {
  const base = (
    process.env.PUBLIC_BASE_URL ?? `https://events.gcode.in${BASE_PATH}`
  ).replace(/\/$/, "");
  return `${base}${path}`;
}

const FONT = "font-family:&quot;Segoe UI&quot;,Arial,sans-serif;";

// A body paragraph in the layout's type style.
export function paragraph(html: string, { color = "#444444", last = false } = {}) {
  const lineHeight = color === "#222222" ? "1.7" : "1.85";
  return `<p class="body-p" style="margin:0 0 ${last ? 32 : 18}px;font-size:15px;color:${color};line-height:${lineHeight};${FONT}">
      ${html}
    </p>`;
}

export function button(href: string, label: string): string {
  return `<div style="text-align:center;margin:0 0 28px;">
    <a href="${escapeHtml(href)}" style="display:inline-block;background:#cc0000;color:#ffffff;padding:14px 32px;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;${FONT}">
      ${label}
    </a>
    </div>`;
}

export const BRAND = `<strong><span style="color:#cc0000;">G</span>CODE</strong>`;

export function wrapLayout(p: {
  pageTitle: string;
  refLine: string;
  heading: string;
  content: string;
}): string {
  return `<!doctype html>
    <html lang="en">
    <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(p.pageTitle)}</title>
    <style>
      [data-ogsc] .dark-section,
      [data-ogsb] .dark-section {
        background-color: #000000 !important;
        color: #ffffff !important;
      }
      @media (prefers-color-scheme: dark) {
        .dark-section { background-color: #000000 !important; color: #ffffff !important; }
      }
      @media only screen and (max-width: 620px) {
        .outer-td { padding: 16px 8px !important; }
        .inner-table { width: 100% !important; }
        .header-td { padding: 24px 20px 18px !important; }
        .body-td { padding: 28px 20px 24px !important; }
        .divider-td { padding: 0 20px !important; }
        .footer-td { padding: 18px 20px !important; }
        .h1 { font-size: 18px !important; }
        .body-p { font-size: 14px !important; }
        .qr-img { width: 160px !important; height: 160px !important; }
      }
    </style>
    </head>
    <body style="margin:0;padding:0;background-color:#f0f0f0;${FONT}">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f0f0f0;">
    <tr>
    <td align="center" class="outer-td" style="padding:32px 16px;">
    <table class="inner-table" width="620" cellpadding="0" cellspacing="0" border="0"
           style="max-width:620px;width:100%;background:#ffffff;border-radius:10px;box-shadow:0 4px 24px rgba(0,0,0,0.14);">

    <!-- HEADER -->
    <tr>
    <td class="header-td dark-section" style="background:#000000;padding:32px 40px 24px;text-align:center;">
    <p style="margin:0;font-size:26px;font-weight:800;letter-spacing:1px;${FONT}">
      <span style="color:#cc0000;">G</span><span style="color:#ffffff;">CODE</span>
    </p>
    <p style="margin:12px 0 0;font-size:13px;letter-spacing:1.5px;font-family:Arial,sans-serif;color:#ffffff;">
      CONNECT | COLLABORATE | CONTRIBUTE
    </p>
    <div style="width:80px;height:2px;background:#cc0000;margin:20px auto 0;border-radius:1px;"></div>
    </td>
    </tr>

    <!-- ACCENT BAR -->
    <tr>
    <td style="background:#cc0000;padding:9px 40px;text-align:center;">
    <p style="margin:0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#ffffff;font-weight:700;font-family:Arial,sans-serif;">
      ${escapeHtml(p.refLine)}
    </p>
    </td>
    </tr>

    <!-- BODY -->
    <tr>
    <td class="body-td" style="padding:40px 44px 32px;">
    <h1 class="h1" style="margin:0 0 24px;font-size:21px;font-weight:700;color:#111111;line-height:1.4;${FONT}">
      ${p.heading}
    </h1>

    ${p.content}

    <!-- Signature -->
    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;">
    <tr>
    <td style="border-left:4px solid #cc0000;padding-left:16px;">
    <p style="margin:0 0 6px;font-size:14px;color:#666666;${FONT}">Warm regards,</p>
    <p style="margin:0 0 3px;font-size:17px;font-weight:800;color:#000000;letter-spacing:0.5px;${FONT}line-height:1.3;">
      Team ${BRAND}
    </p>
    <p style="margin:0 0 2px;font-size:14px;font-weight:500;color:#333333;${FONT}">Bengaluru, Karnataka</p>
    </td>
    </tr>
    </table>

    </td>
    </tr>

    <!-- DIVIDER -->
    <tr>
    <td class="divider-td" style="padding:0 44px;">
    <div style="height:1px;background:linear-gradient(to right,#cc0000,#888888,transparent);"></div>
    </td>
    </tr>

    <!-- FOOTER -->
    <tr>
    <td class="footer-td dark-section" style="background:#000000;padding:22px 44px;text-align:center;">
    <p style="margin:0 0 5px;font-size:12px;font-weight:800;letter-spacing:3px;color:#cc0000;font-family:Arial,sans-serif;">
      G<span style="color:#ffffff;">CODE</span> &nbsp;|&nbsp; POWER IT UP
    </p>
    <p style="margin:0;font-size:11px;color:#777777;line-height:1.6;font-family:Arial,sans-serif;">
      Empowering Institutions &nbsp;&bull;&nbsp; Students &nbsp;&bull;&nbsp; Startups &nbsp;&bull;&nbsp; Corporate Ecosystem
    </p>
    </td>
    </tr>

    </table>
    </td>
    </tr>
    </table>
    </body>
    </html>`;
}
