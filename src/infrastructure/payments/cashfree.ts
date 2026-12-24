import "server-only";

// The Cashfree client (orders, refunds, payouts, webhook signatures) lives in
// the shared cashfree package. One mode per deployment, keys from env only:
//
//   CASHFREE_ENV                    production | sandbox (missing → sandbox)
//   CASHFREE_APP_ID / _SECRET_KEY   that mode's gateway keys
//   CASHFREE_API_VERSION            optional x-api-version
//
// What stays here is Events' own order settings:
//
//   CASHFREE_RETURN_BASE_URL        optional; where Cashfree sends the buyer
//                                   back. Default: PUBLIC_BASE_URL (siteUrl).
//   CASHFREE_NOTIFY_URL             optional webhook URL sent with each order
//   CASHFREE_ORDER_EXPIRY_MINUTES   optional, 16–1440 (default 30)
export {
  cashfree,
  cashfreeConfig,
  CashfreeError,
  verifyWebhookSignature,
  type Cashfree,
  type CashfreeMode,
} from "@globalcommunityofdomainexpert/cashfree";

import type { CashfreeMode } from "@globalcommunityofdomainexpert/cashfree";
import { siteUrl } from "@/server/email/layout";

const DEFAULT_EXPIRY_MIN = 30;

// GCODE_PAYMENT_ORDERS_CF.cf_env keeps the PL/SQL package's codes.
export type CfEnvCode = "PROD" | "TEST";
export const envCode = (mode: CashfreeMode): CfEnvCode =>
  mode === "production" ? "PROD" : "TEST";

export function expiryMinutes(): number {
  const raw = Number.parseInt(process.env.CASHFREE_ORDER_EXPIRY_MINUTES ?? "", 10);
  const minutes = Number.isNaN(raw) ? DEFAULT_EXPIRY_MIN : raw;
  return Math.min(Math.max(minutes, 16), 1440);
}

// The register page of the event, with {order_id} for Cashfree to fill in.
// CASHFREE_RETURN_BASE_URL is the site root without the /events base path.
export function returnUrl(eventId: number): string {
  const path = `/${eventId}/register?cf_order_id={order_id}`;
  const base = process.env.CASHFREE_RETURN_BASE_URL?.replace(/\/+$/, "");
  return base ? `${base}/events${path}` : siteUrl(path);
}

export function notifyUrl(): string | undefined {
  return process.env.CASHFREE_NOTIFY_URL || undefined;
}
