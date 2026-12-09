import "server-only";
import type { SessionUser } from "@/server/auth/session";
import { AppError } from "@/server/http/errors";
import * as node from "./cashfree.service";
import { paymentsRepository as repo } from "./payments.repository";
import type {
  CreatePaymentOrderBody,
  PaymentOrderResult,
  PaymentStatus,
  PaymentVerification,
} from "./payments.schemas";

// Two interchangeable paths over the same order table:
//   PAYMENTS_DRIVER=node  cashfree.service.ts — Node calls Cashfree (keys in
//                         env, see src/infrastructure/payments/cashfree.ts)
//   anything else         GCODE_CASHFREE_PAYMENTS_API (keys in
//                         GCODE_APP_SECRETS), the default until the Node path
//                         has been tested with real money.
// Both enforce every registration rule (window, capacity, already
// registered, verified email, phone) with the same messages, which reach
// the user as 400s.
// On Postgres the package doesn't exist, so the Node path is the only one
// (unless PAYMENTS_DRIVER is set explicitly).
const nodePath = () =>
  (process.env.PAYMENTS_DRIVER ??
    (process.env.DB_DRIVER === "postgres" ? "node" : "")) === "node";

export const paymentsService = {
  async createOrder(
    eventId: number,
    body: CreatePaymentOrderBody,
    user: SessionUser | null,
  ): Promise<PaymentOrderResult> {
    if (nodePath()) return node.createOrder(eventId, body, user);
    // Identity from the session when signed in; the body only for guests.
    const who = user
      ? { userId: user.userId }
      : { email: body.email, fullName: body.fullName };
    const row = await repo.createOrder({
      eventId,
      ...who,
      quantity: body.quantity,
      category: body.category,
      phone: body.phone,
      couponCode: body.couponCode,
    });
    if (row.isFree === 1) {
      return { free: true, participantId: row.participantId! };
    }
    if (!row.orderId || !row.paymentSessionId) {
      throw new AppError(
        "UNAVAILABLE",
        "Couldn't start the payment. Please try again.",
      );
    }
    return {
      free: false,
      orderId: row.orderId,
      paymentSessionId: row.paymentSessionId,
      amount: row.amount!,
      currency: row.currency ?? "INR",
      env: row.cfEnv === "TEST" ? "test" : "prod",
    };
  },

  async verify(orderId: string): Promise<PaymentVerification> {
    if (nodePath()) return node.verifyOrder(orderId);
    const out = await repo.verifyOrder(orderId);
    return {
      status: out.status as PaymentStatus,
      participantId: out.participantId,
    };
  },

  // Cashfree's server-to-server notification: the signature is checked and
  // the order re-read from Cashfree.
  processWebhook(input: Parameters<typeof repo.processWebhook>[0]) {
    return nodePath() ? node.processWebhook(input) : repo.processWebhook(input);
  },
};
