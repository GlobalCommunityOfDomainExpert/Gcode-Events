import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  cashfree,
  cashfreeConfig,
  CashfreeError,
  envCode,
  expiryMinutes,
  notifyUrl,
  returnUrl,
  verifyWebhookSignature,
  type Cashfree,
} from "@/infrastructure/payments/cashfree";
import type { SessionUser } from "@/server/auth/session";
import { AppError } from "@/server/http/errors";
import { checkCoupon } from "@/server/modules/coupons/coupons.service";
import { createRegistration } from "@/server/modules/participants/registration";
import { cashfreeRepository as repo } from "./cashfree.repository";
import type {
  CreatePaymentOrderBody,
  PaymentOrderResult,
  PaymentStatus,
  PaymentVerification,
} from "./payments.schemas";

// Payments: GCODE_CASHFREE_PAYMENTS_API ported to Node, which calls Cashfree
// and checks webhook signatures. Cashfree keys come from env only. Error
// texts are the old package's. Orders live in GCODE_PAYMENT_ORDERS_CF.

const CLOSED_STATUSES = [
  "DRAFT",
  "APPROVAL_PENDING",
  "REGISTRATION_CLOSED",
  "COMPLETED",
  "CANCELLED",
];

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const paise = (rupees: number) => Math.round(rupees * 100);

// Cashfree takes a 10-digit mobile: "+91 98765 43210" keeps the last 10.
export function normalizePhone(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/[^0-9]/g, "");
  if (digits.length < 10)
    throw AppError.badRequest("A valid 10-digit phone number is required for payment.");
  return digits.slice(-10);
}

// Letters, digits, _ and - only. Account ids are plain integers (≤ 40
// digits fit as-is); guests get a stable hash of their email.
export function customerId(userId: string | null, email: string): string {
  if (userId) return /^[1-9][0-9]{0,39}$/.test(userId) ? `u${userId}` : `u${sha256Hex(userId).slice(0, 32)}`;
  return `g${sha256Hex(email.toLowerCase()).slice(0, 32)}`;
}

// The deployment's Cashfree client (one mode, CASHFREE_ENV). Unconfigured or
// an unknown mode is a 400 like any other gateway failure.
async function client(): Promise<Cashfree> {
  const cf = await gateway(async () => cashfree());
  if (!cf) throw AppError.badRequest("Payment gateway is not configured.");
  return cf;
}

// Gateway and config failures reach the user as the package's 400s did.
async function gateway<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof CashfreeError) throw AppError.badRequest(err.message);
    throw err;
  }
}

/** Ported from create_order: every registration rule before money moves. */
export async function createOrder(
  eventId: number,
  body: CreatePaymentOrderBody,
  user: SessionUser | null,
): Promise<PaymentOrderResult> {
  const cf = await client();
  const env = envCode(cf.env);
  const quantity = body.quantity;
  const category = (body.category ?? "ATTENDEE").toUpperCase();
  if (!Number.isInteger(quantity) || quantity < 1)
    throw AppError.badRequest("Quantity must be a whole number of at least 1.");
  if (category !== "ATTENDEE" && category !== "PARTICIPANT")
    throw AppError.badRequest("Unknown registration category.");
  const participant = category === "PARTICIPANT";

  // Signed in: name and email from the account; a phone typed on the form
  // wins over the stored one.
  let email: string;
  let fullName: string | null;
  let phoneRaw = body.phone ?? null;
  const userId = user?.userId ?? null;
  if (userId) {
    const account = await repo.account(userId);
    if (!account) throw AppError.badRequest("Account not found.");
    email = account.email;
    fullName = account.full_name;
    phoneRaw = body.phone || account.phone;
  } else {
    email = body.email?.trim() ?? "";
    fullName = body.fullName?.trim() || null;
    if (!email || !fullName) throw AppError.badRequest("Name and email are required.");
  }

  const event = await repo.orderEvent(eventId);
  if (!event) throw AppError.badRequest("Event not found.");
  if (event.status_code && CLOSED_STATUSES.includes(event.status_code))
    throw AppError.badRequest("Registration is not open for this event.");
  if (event.is_external === 1)
    throw AppError.badRequest("This event is registered on an external site.");
  if (
    (participant && event.participant_registration_enabled === 0) ||
    (!participant && event.attendee_registration_enabled === 0)
  )
    throw AppError.badRequest("Registration for this pass type is not open.");

  const price = participant ? event.participant_price : event.ticket_price;
  if (price === null || price <= 0)
    throw AppError.badRequest("Event is free - no payment order needed.");

  const maxPerReg = participant
    ? event.participant_max_tickets_per_registration
    : event.max_tickets_per_registration;
  if (maxPerReg !== null && quantity > maxPerReg)
    throw AppError.badRequest(`Maximum ${maxPerReg} ticket(s) allowed per registration.`);

  if (participant ? event.participant_not_open : event.attendee_not_open)
    throw AppError.badRequest("Registration has not opened yet.");
  if (participant ? event.participant_closed : event.attendee_closed)
    throw AppError.badRequest("Registration is closed.");

  if (await repo.findRegistration(eventId, userId, email))
    throw AppError.badRequest("You are already registered for this event.");

  if (!userId && !(await repo.emailIsKnown(email)))
    throw AppError.badRequest(
      "Email not verified. Please verify your email before registering.",
    );

  // Capacity counts other buyers' open orders too, so two people can't both
  // be sold the last seat.
  const capacity = participant ? event.participant_capacity : event.max_attendees;
  if (capacity !== null) {
    const { booked, held } = await repo.taken(eventId, category, email);
    if (booked + held + quantity > capacity) {
      throw AppError.badRequest(
        `Only ${Math.max(capacity - booked - held, 0)} ticket(s) left for this event.`,
      );
    }
  }

  // Price and coupon, always server-side.
  const originalAmount = round2(price * quantity);
  let amount = originalAmount;
  let couponId: number | null = null;
  const code = body.couponCode?.trim();
  if (code) {
    const coupon = await checkCoupon({ eventId, code, category, quantity, email });
    if (coupon.error) throw AppError.badRequest(`Invalid coupon: ${coupon.error}`);
    couponId = coupon.couponId;
    if (coupon.finalAmount <= 0) {
      // Covers everything: register straight away, no gateway.
      const participantId = await createRegistration({
        eventId,
        ...(userId ? { userId } : { email, fullName: fullName ?? undefined }),
        phone: phoneRaw ?? undefined,
        quantity,
        category,
        skipWindowCheck: true,
        skipEmailVerification: false,
      });
      await repo.recordRedemption(couponId, email, null);
      return { free: true, participantId };
    }
    amount = round2(coupon.finalAmount);
  }

  const phone = normalizePhone(phoneRaw);
  if (amount < 1) throw AppError.badRequest("Cashfree minimum order amount is 1.00 INR.");

  const reusable = await repo.reusableOrder({
    eventId,
    email,
    category,
    quantity,
    amountPaise: paise(amount),
    couponId,
    env,
  });
  if (reusable) {
    return {
      free: false,
      orderId: reusable.cf_order_id,
      paymentSessionId: reusable.payment_session_id,
      amount,
      currency: "INR",
      env: env === "TEST" ? "test" : "prod",
    };
  }

  const cfOrderId = `GC${eventId}_${randomBytes(10).toString("hex")}`;
  const expiresOn = new Date(Date.now() + expiryMinutes() * 60_000);
  const created = await gateway(() =>
    cf.createOrder({
      orderId: cfOrderId,
      amountMinor: paise(amount),
      customer: {
        id: customerId(userId, email),
        // Left out by the client when shorter than Cashfree's 3 characters.
        name: fullName,
        email: email.slice(0, 100),
        phone,
      },
      returnUrl: returnUrl(eventId),
      notifyUrl: notifyUrl(),
      expiresAt: expiresOn,
      note: `GCODE event ${eventId}`.slice(0, 200),
    }),
  );

  // Written only once Cashfree has accepted the order.
  await repo.insertOrder({
    eventId,
    cfOrderId,
    paymentSessionId: created.paymentSessionId,
    userId,
    quantity,
    originalPaise: paise(originalAmount),
    amountPaise: paise(amount),
    email,
    fullName,
    phone,
    category,
    couponId,
    expiresOn,
    env,
  });
  return {
    free: false,
    orderId: cfOrderId,
    paymentSessionId: created.paymentSessionId,
    amount,
    currency: "INR",
    env: env === "TEST" ? "test" : "prod",
  };
}

/**
 * Ported from finalize_order: the only place a paid order becomes a
 * registration. The order is claimed with a committed compare-and-set, so
 * the browser's verify and the webhook can't both register it; a claim
 * stuck for 2+ minutes can be taken over.
 */
export async function finalizeOrder(
  cfOrderId: string,
  paymentId: string | null,
): Promise<PaymentVerification> {
  let reclaim = false;
  if (!(await repo.claim(cfOrderId, paymentId))) {
    reclaim = await repo.reclaimStale(cfOrderId);
    if (!reclaim) {
      const row = await repo.order(cfOrderId);
      // Someone else is mid-flight: poll again.
      const status = row?.status === "PROCESSING" ? "PENDING" : (row?.status ?? "PENDING");
      return { status: status as PaymentStatus, participantId: row?.participant_id ?? null };
    }
  }
  const row = await repo.order(cfOrderId);
  if (!row) throw AppError.badRequest("Payment order not found.");

  // Registered some other way since the order was created: this payment
  // didn't buy that registration. (A reclaim may find its own, though.)
  if (!reclaim) {
    const existing = await repo.findRegistration(row.event_id, row.user_id, row.email);
    if (existing) {
      await repo.markUnregistered(
        cfOrderId,
        `ALREADY_REGISTERED: participant ${existing} exists. Refund this payment.`,
      );
      return { status: "PAID_UNREGISTERED", participantId: null };
    }
  }

  let participantId: number;
  try {
    participantId = await createRegistration({
      eventId: row.event_id,
      ...(row.user_id
        ? { userId: row.user_id }
        : { email: row.email, fullName: row.full_name ?? undefined }),
      phone: row.phone ?? undefined,
      quantity: row.quantity,
      category: row.category,
      // Paid already: late-window and unverified-email cases still register
      // (both were checked at order time). Capacity is checked again.
      skipWindowCheck: true,
      skipEmailVerification: true,
      status: "CONFIRMED",
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    await repo.markUnregistered(cfOrderId, `REGISTRATION_FAILED: ${reason}`);
    return { status: "PAID_UNREGISTERED", participantId: null };
  }
  await repo.markPaid(cfOrderId, participantId);

  // Best effort; never undoes a registration someone paid for.
  if (row.coupon_id !== null) {
    await repo
      .recordRedemption(row.coupon_id, row.email, cfOrderId)
      .catch((err) => console.error("[payments] coupon redemption failed", cfOrderId, err));
  }
  return { status: "PAID", participantId };
}

/** Ported from verify_order: Cashfree alone says whether it was paid. */
export async function verifyOrder(cfOrderId: string): Promise<PaymentVerification> {
  const row = await repo.order(cfOrderId);
  if (!row) throw AppError.badRequest("Payment order not found.");
  if (row.status === "PAID" || row.status === "PAID_UNREGISTERED")
    return { status: row.status, participantId: row.participant_id };

  // One mode per deployment: an order made in the other mode can't be
  // checked with these keys.
  const cf = await client();
  if (row.cf_env !== envCode(cf.env))
    throw AppError.badRequest(
      `This order was made in Cashfree ${row.cf_env === "PROD" ? "production" : "sandbox"} mode; this server runs in ${cf.env} mode.`,
    );
  const outcome = await gateway(() => cf.orderOutcome(cfOrderId));

  if (outcome.status === "PAID") {
    if (outcome.amountMinor !== row.amount) {
      await repo.markUnregistered(
        cfOrderId,
        `AMOUNT_MISMATCH: expected ${row.amount / 100} INR, Cashfree reports ${outcome.amountMinor === null ? "nothing" : `${outcome.amountMinor / 100}`} INR`,
      );
      return { status: "PAID_UNREGISTERED", participantId: null };
    }
    return finalizeOrder(cfOrderId, outcome.paymentId || null);
  }

  // Expired or terminated: can no longer be paid.
  if (outcome.status === "EXPIRED") {
    await repo.markExpired(cfOrderId);
    return { status: "FAILED", participantId: null };
  }
  // Still open (FAILED only means the last attempt failed): it can be retried
  // on the same order until it expires, so this is PENDING.
  return { status: "PENDING", participantId: null };
}

/**
 * Ported from process_webhook. Every delivery is logged. A bad or missing
 * signature is REJECTED (401); an unknown order is acknowledged; anything
 * else re-verifies the order with Cashfree, and a failure there throws so
 * Cashfree retries.
 */
export async function processWebhook(input: {
  payload: string;
  signature: string | null;
  timestamp: string | null;
  idempotencyKey: string | null;
}): Promise<"OK" | "REJECTED"> {
  const log = (e: Partial<Parameters<typeof repo.logWebhook>[0]> & { note: string }) =>
    repo.logWebhook({
      orderId: null,
      type: null,
      idempotencyKey: input.idempotencyKey,
      signatureOk: false,
      processed: false,
      payload: input.payload || null,
      ...e,
    });

  if (!input.payload) {
    await log({ note: "Empty or oversized payload", payload: null });
    return "REJECTED";
  }
  if (!input.signature || !input.timestamp) {
    await log({ note: "Missing signature/timestamp header" });
    return "REJECTED";
  }
  const secret = (() => {
    try {
      return cashfreeConfig()?.secretKey ?? "";
    } catch {
      return ""; // unknown CASHFREE_ENV: nothing can verify
    }
  })();
  if (!verifyWebhookSignature(input.payload, input.signature, input.timestamp, secret)) {
    await log({ note: "Signature mismatch" });
    return "REJECTED";
  }

  let type: string | null = null;
  let orderId: string | null = null;
  try {
    const body = JSON.parse(input.payload) as {
      type?: string;
      data?: { order?: { order_id?: string } };
    };
    type = body.type ?? null;
    orderId = body.data?.order?.order_id ?? null;
  } catch {
    // Signed but not JSON: nothing to act on.
  }
  if (!orderId || !(await repo.order(orderId))) {
    // e.g. the dashboard's "Test" button. Acknowledge so it isn't retried.
    await log({ orderId, type, signatureOk: true, note: "Unknown order id - ignored" });
    return "OK";
  }

  try {
    const result = await verifyOrder(orderId);
    await log({ orderId, type, signatureOk: true, processed: true, note: `status=${result.status}` });
    return "OK";
  } catch (err) {
    await log({
      orderId,
      type,
      signatureOk: true,
      note: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
