import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Cashfree Payment Gateway (PG API) over HTTP, for the Node payments path
// (PAYMENTS_DRIVER=node). Replaces the HTTP and HMAC code inside
// GCODE_CASHFREE_PAYMENTS_API. Keys come from env, named like the
// GCODE_APP_SECRETS rows they replace:
//
//   CASHFREE_ENV                    production | sandbox (missing → production)
//   CASHFREE_PROD_APP_ID / _SECRET_KEY / _BASE_URL / _RETURN_BASE_URL
//   CASHFREE_TEST_APP_ID / _SECRET_KEY / _BASE_URL / _RETURN_BASE_URL
//   CASHFREE_API_VERSION            required (the x-api-version header)
//   CASHFREE_NOTIFY_URL             optional webhook URL sent with each order
//   CASHFREE_ORDER_EXPIRY_MINUTES   optional, 16–1440 (default 30)
//
// Never logs or returns a key.

export type CashfreeEnv = "PROD" | "TEST";

const DEFAULT_BASE_URL: Record<CashfreeEnv, string> = {
  PROD: "https://api.cashfree.com/pg",
  TEST: "https://sandbox.cashfree.com/pg",
};

const DEFAULT_EXPIRY_MIN = 30;

// Raised for config or gateway failures. `message` is safe to show users
// (it never contains a key), matching the package's ORA-20030/20031 text.
export class CashfreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CashfreeError";
  }
}

const envName = (env: CashfreeEnv) => (env === "PROD" ? "CASHFREE_PROD" : "CASHFREE_TEST");

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new CashfreeError(`Missing config ${name}.`);
  return value;
}

// The environment new orders are created in. Missing means production, so
// a misconfiguration never falls into the sandbox by accident.
export function currentEnv(): CashfreeEnv {
  const v = (process.env.CASHFREE_ENV ?? "PROD").trim().toUpperCase();
  if (v === "PROD" || v === "PRODUCTION") return "PROD";
  if (v === "TEST" || v === "SANDBOX") return "TEST";
  throw new CashfreeError("Unknown payment environment.");
}

export function expiryMinutes(): number {
  const raw = Number.parseInt(process.env.CASHFREE_ORDER_EXPIRY_MINUTES ?? "", 10);
  const minutes = Number.isNaN(raw) ? DEFAULT_EXPIRY_MIN : raw;
  return Math.min(Math.max(minutes, 16), 1440);
}

export function returnBaseUrl(env: CashfreeEnv): string | null {
  return process.env[`${envName(env)}_RETURN_BASE_URL`] || null;
}

export function notifyUrl(): string | null {
  return process.env.CASHFREE_NOTIFY_URL || null;
}

async function call<T>(
  env: CashfreeEnv,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const base = process.env[`${envName(env)}_BASE_URL`] || DEFAULT_BASE_URL[env];
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-client-id": required(`${envName(env)}_APP_ID`),
      "x-client-secret": required(`${envName(env)}_SECRET_KEY`),
      "x-api-version": required("CASHFREE_API_VERSION"),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let message: string | null = null;
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? null;
    } catch {
      // not JSON
    }
    throw new CashfreeError(
      `Cashfree ${method} ${path} failed (HTTP ${res.status}): ${message ?? text.slice(0, 300)}`,
    );
  }
  return JSON.parse(text) as T;
}

export interface CreateOrderRequest {
  order_id: string;
  order_amount: number;
  order_currency: "INR";
  order_expiry_time: string;
  order_note: string;
  customer_details: {
    customer_id: string;
    customer_name?: string;
    customer_email: string;
    customer_phone: string;
  };
  order_meta?: { return_url?: string; notify_url?: string };
}

export const cashfree = {
  createOrder(env: CashfreeEnv, order: CreateOrderRequest) {
    return call<{ payment_session_id?: string }>(env, "POST", "/orders", order);
  },

  getOrder(env: CashfreeEnv, orderId: string) {
    return call<{ order_status?: string; order_amount?: number }>(
      env,
      "GET",
      `/orders/${encodeURIComponent(orderId)}`,
    );
  },

  getPayments(env: CashfreeEnv, orderId: string) {
    return call<{ payment_status?: string; cf_payment_id?: string | number }[]>(
      env,
      "GET",
      `/orders/${encodeURIComponent(orderId)}/payments`,
    );
  },

  /**
   * Which environment signed a webhook: base64(HMAC-SHA256(timestamp +
   * rawBody, secretKey)), tried with each configured secret (test and live
   * orders share one URL). Null when none matches. The body must be the
   * bytes as received, never re-serialised.
   */
  webhookSigner(payload: string, signature: string, timestamp: string): CashfreeEnv | null {
    const given = Buffer.from(signature);
    for (const env of ["PROD", "TEST"] as const) {
      const secret = process.env[`${envName(env)}_SECRET_KEY`];
      if (!secret) continue;
      const expected = Buffer.from(
        createHmac("sha256", secret).update(timestamp + payload).digest("base64"),
      );
      if (expected.length === given.length && timingSafeEqual(expected, given)) return env;
    }
    return null;
  },
};
