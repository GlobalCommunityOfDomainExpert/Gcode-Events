import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/server/auth/session";

const repo = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof vi.fn>>);
const gateway = vi.hoisted(() => ({
  createOrder: vi.fn(),
  getOrder: vi.fn(),
  getPayments: vi.fn(),
  webhookSigner: vi.fn(),
}));
const registration = vi.hoisted(() => ({ createRegistration: vi.fn() }));
const coupons = vi.hoisted(() => ({ checkCoupon: vi.fn() }));

vi.mock("./cashfree.repository", () => ({ cashfreeRepository: repo }));
vi.mock("@/server/modules/participants/registration", () => registration);
vi.mock("@/server/modules/coupons/coupons.service", () => coupons);
vi.mock("@/infrastructure/payments/cashfree", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/infrastructure/payments/cashfree")>();
  return { ...real, cashfree: gateway };
});

const svc = await import("./cashfree.service");

const member: SessionUser = { userId: "7", role: "PARTICIPANT", fullName: "Bo", email: "bo@x.com" };
const body = { quantity: 2, category: "ATTENDEE" as const, phone: "+91 98765 43210" };

const event = (over = {}) => ({
  ticket_price: 499.5,
  participant_price: 999,
  max_attendees: null,
  max_tickets_per_registration: null,
  participant_capacity: null,
  participant_max_tickets_per_registration: null,
  attendee_registration_enabled: 1,
  participant_registration_enabled: 1,
  is_external: 0,
  status_code: "PUBLISHED",
  attendee_not_open: 0,
  attendee_closed: 0,
  participant_not_open: 0,
  participant_closed: 0,
  ...over,
});

const orderRow = (over = {}) => ({
  event_id: 10,
  cf_order_id: "GC10_abc",
  cf_env: "PROD",
  status: "CREATED",
  user_id: "7",
  email: "bo@x.com",
  full_name: "Bo",
  phone: "9876543210",
  category: "ATTENDEE",
  quantity: 2,
  amount: 99900,
  coupon_id: null,
  participant_id: null,
  ...over,
});

beforeEach(() => {
  vi.stubEnv("CASHFREE_ENV", "production");
  vi.stubEnv("CASHFREE_PROD_RETURN_BASE_URL", "https://events.gcode.in/");
  vi.stubEnv("CASHFREE_NOTIFY_URL", "https://events.gcode.in/api/v1/webhooks/cashfree");
  for (const n of [
    "account",
    "orderEvent",
    "findRegistration",
    "emailIsKnown",
    "taken",
    "reusableOrder",
    "insertOrder",
    "order",
    "claim",
    "reclaimStale",
    "markPaid",
    "markUnregistered",
    "markExpired",
    "recordRedemption",
    "logWebhook",
  ])
    repo[n] = vi.fn(async () => null);
  repo.account.mockResolvedValue({ email: "bo@x.com", full_name: "Bo", phone: null });
  repo.orderEvent.mockResolvedValue(event());
  repo.emailIsKnown.mockResolvedValue(true);
  repo.taken.mockResolvedValue({ booked: 0, held: 0 });
  repo.recordRedemption.mockResolvedValue(true);
  for (const fn of Object.values(gateway)) fn.mockReset();
  gateway.createOrder.mockResolvedValue({ payment_session_id: "session_1" });
  registration.createRegistration.mockReset().mockResolvedValue(900);
  coupons.checkCoupon.mockReset();
});

describe("createOrder", () => {
  it("prices on the server and creates the order at Cashfree, then records it", async () => {
    const result = await svc.createOrder(10, body, member);
    expect(result).toMatchObject({
      free: false,
      paymentSessionId: "session_1",
      amount: 999,
      currency: "INR",
      env: "prod",
    });
    const [env, request] = gateway.createOrder.mock.calls[0];
    expect(env).toBe("PROD");
    expect(request).toMatchObject({
      order_amount: 999,
      order_currency: "INR",
      order_note: "GCODE event 10",
      customer_details: {
        customer_id: "u7",
        customer_email: "bo@x.com",
        customer_phone: "9876543210",
      },
      order_meta: {
        return_url: "https://events.gcode.in/events/10/register?cf_order_id={order_id}",
        notify_url: "https://events.gcode.in/api/v1/webhooks/cashfree",
      },
    });
    expect(request.order_id).toMatch(/^GC10_[0-9a-f]{20}$/);
    expect(request.order_expiry_time).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);
    // "Bo" is too short for Cashfree's customer_name.
    expect(request.customer_details).not.toHaveProperty("customer_name");
    expect(repo.insertOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        cfOrderId: request.order_id,
        userId: "7",
        originalPaise: 99900,
        amountPaise: 99900,
        phone: "9876543210",
        env: "PROD",
      }),
    );
  });

  it("reuses an identical open order instead of creating another", async () => {
    repo.reusableOrder.mockResolvedValue({ cf_order_id: "GC10_old", payment_session_id: "s_old" });
    await expect(svc.createOrder(10, body, member)).resolves.toMatchObject({
      orderId: "GC10_old",
      paymentSessionId: "s_old",
    });
    expect(gateway.createOrder).not.toHaveBeenCalled();
  });

  it.each([
    ["a draft event", { status_code: "DRAFT" }, "Registration is not open for this event."],
    ["an external event", { is_external: 1 }, "This event is registered on an external site."],
    ["a switched-off pass", { attendee_registration_enabled: 0 }, "Registration for this pass type is not open."],
    ["a free event", { ticket_price: 0 }, "Event is free - no payment order needed."],
    ["too many tickets", { max_tickets_per_registration: 1 }, "Maximum 1 ticket(s) allowed per registration."],
    ["a window not open", { attendee_not_open: 1 }, "Registration has not opened yet."],
    ["a closed window", { attendee_closed: 1 }, "Registration is closed."],
  ])("refuses %s before any money moves", async (_, over, message) => {
    repo.orderEvent.mockResolvedValue(event(over));
    await expect(svc.createOrder(10, body, member)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
    });
    expect(gateway.createOrder).not.toHaveBeenCalled();
  });

  it("refuses someone already registered", async () => {
    repo.findRegistration.mockResolvedValue(55);
    await expect(svc.createOrder(10, body, member)).rejects.toMatchObject({
      message: "You are already registered for this event.",
    });
  });

  it("counts other buyers' open orders against capacity", async () => {
    repo.orderEvent.mockResolvedValue(event({ max_attendees: 10 }));
    repo.taken.mockResolvedValue({ booked: 7, held: 2 });
    await expect(svc.createOrder(10, body, member)).rejects.toMatchObject({
      message: "Only 1 ticket(s) left for this event.",
    });
  });

  it("needs a known or verified email from a guest", async () => {
    repo.emailIsKnown.mockResolvedValue(false);
    await expect(
      svc.createOrder(10, { ...body, email: "g@x.com", fullName: "Gee" }, null),
    ).rejects.toMatchObject({
      message: "Email not verified. Please verify your email before registering.",
    });
    await expect(svc.createOrder(10, body, null)).rejects.toMatchObject({
      message: "Name and email are required.",
    });
  });

  it("gives guests a hashed customer id", async () => {
    await svc.createOrder(10, { ...body, email: "G@x.com", fullName: "Gee Gee" }, null);
    const request = gateway.createOrder.mock.calls[0][1];
    expect(request.customer_details.customer_id).toMatch(/^g[0-9a-f]{32}$/);
    expect(request.customer_details.customer_name).toBe("Gee Gee");
  });

  it("needs a 10-digit phone", async () => {
    await expect(svc.createOrder(10, { ...body, phone: "12345" }, member)).rejects.toMatchObject({
      message: "A valid 10-digit phone number is required for payment.",
    });
  });

  it("applies a coupon, and rejects an invalid one with the package's text", async () => {
    coupons.checkCoupon.mockResolvedValue({ error: null, couponId: 3, finalAmount: 899.555 });
    await svc.createOrder(10, { ...body, couponCode: " SAVE " }, member);
    expect(coupons.checkCoupon).toHaveBeenCalledWith(
      expect.objectContaining({ code: "SAVE", email: "bo@x.com", quantity: 2 }),
    );
    expect(gateway.createOrder.mock.calls[0][1].order_amount).toBe(899.56);
    expect(repo.insertOrder).toHaveBeenCalledWith(
      expect.objectContaining({ couponId: 3, amountPaise: 89956, originalPaise: 99900 }),
    );

    coupons.checkCoupon.mockResolvedValue({ error: "EXPIRED" });
    await expect(svc.createOrder(10, { ...body, couponCode: "OLD" }, member)).rejects.toMatchObject({
      message: "Invalid coupon: EXPIRED",
    });
  });

  it("registers straight away when a coupon covers everything", async () => {
    coupons.checkCoupon.mockResolvedValue({ error: null, couponId: 3, finalAmount: 0 });
    await expect(
      svc.createOrder(10, { ...body, couponCode: "FREE" }, member),
    ).resolves.toEqual({ free: true, participantId: 900 });
    expect(registration.createRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "7", quantity: 2, skipWindowCheck: true }),
    );
    expect(repo.recordRedemption).toHaveBeenCalledWith(3, "bo@x.com", null);
    expect(gateway.createOrder).not.toHaveBeenCalled();
  });

  it("refuses an order under the Cashfree minimum", async () => {
    coupons.checkCoupon.mockResolvedValue({ error: null, couponId: 3, finalAmount: 0.5 });
    await expect(svc.createOrder(10, { ...body, couponCode: "X" }, member)).rejects.toMatchObject({
      message: "Cashfree minimum order amount is 1.00 INR.",
    });
  });

  it("surfaces a Cashfree failure as a 400 and records nothing", async () => {
    const { CashfreeError } = await import("@/infrastructure/payments/cashfree");
    gateway.createOrder.mockRejectedValue(new CashfreeError("Cashfree POST /orders failed (HTTP 401): bad key"));
    await expect(svc.createOrder(10, body, member)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Cashfree POST /orders failed (HTTP 401): bad key",
    });
    expect(repo.insertOrder).not.toHaveBeenCalled();
  });
});

describe("finalizeOrder", () => {
  beforeEach(() => {
    repo.claim.mockResolvedValue(true);
    repo.order.mockResolvedValue(orderRow());
  });

  it("registers the buyer as CONFIRMED and marks the order paid", async () => {
    await expect(svc.finalizeOrder("GC10_abc", "pay_1")).resolves.toEqual({
      status: "PAID",
      participantId: 900,
    });
    expect(repo.claim).toHaveBeenCalledWith("GC10_abc", "pay_1");
    expect(registration.createRegistration).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: 10,
        userId: "7",
        quantity: 2,
        status: "CONFIRMED",
        skipWindowCheck: true,
        skipEmailVerification: true,
      }),
    );
    expect(repo.markPaid).toHaveBeenCalledWith("GC10_abc", 900);
  });

  it("lets the loser of the race poll again", async () => {
    repo.claim.mockResolvedValue(false);
    repo.reclaimStale.mockResolvedValue(false);
    repo.order.mockResolvedValue(orderRow({ status: "PROCESSING" }));
    await expect(svc.finalizeOrder("GC10_abc", null)).resolves.toEqual({
      status: "PENDING",
      participantId: null,
    });
    expect(registration.createRegistration).not.toHaveBeenCalled();
  });

  it("refuses to pretend a payment bought someone's existing registration", async () => {
    repo.findRegistration.mockResolvedValue(55);
    await expect(svc.finalizeOrder("GC10_abc", null)).resolves.toMatchObject({
      status: "PAID_UNREGISTERED",
    });
    expect(repo.markUnregistered).toHaveBeenCalledWith(
      "GC10_abc",
      "ALREADY_REGISTERED: participant 55 exists. Refund this payment.",
    );
  });

  it("treats an existing registration as its own after a reclaim", async () => {
    repo.claim.mockResolvedValue(false);
    repo.reclaimStale.mockResolvedValue(true);
    repo.findRegistration.mockResolvedValue(55);
    await expect(svc.finalizeOrder("GC10_abc", null)).resolves.toMatchObject({ status: "PAID" });
    expect(repo.findRegistration).not.toHaveBeenCalled();
  });

  it("flags a paid order whose registration failed for a refund", async () => {
    registration.createRegistration.mockRejectedValue(new Error("Only 0 ticket(s) left for this event."));
    await expect(svc.finalizeOrder("GC10_abc", null)).resolves.toMatchObject({
      status: "PAID_UNREGISTERED",
    });
    expect(repo.markUnregistered).toHaveBeenCalledWith(
      "GC10_abc",
      "REGISTRATION_FAILED: Only 0 ticket(s) left for this event.",
    );
    expect(repo.markPaid).not.toHaveBeenCalled();
  });

  it("records the coupon redemption, best effort", async () => {
    repo.order.mockResolvedValue(orderRow({ coupon_id: 3 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    repo.recordRedemption.mockRejectedValue(new Error("db"));
    await expect(svc.finalizeOrder("GC10_abc", null)).resolves.toMatchObject({ status: "PAID" });
    expect(repo.recordRedemption).toHaveBeenCalledWith(3, "bo@x.com", "GC10_abc");
    log.mockRestore();
  });
});

describe("verifyOrder", () => {
  beforeEach(() => {
    repo.order.mockResolvedValue(orderRow());
    repo.claim.mockResolvedValue(true);
  });

  it("answers settled orders without asking Cashfree", async () => {
    repo.order.mockResolvedValue(orderRow({ status: "PAID", participant_id: 900 }));
    await expect(svc.verifyOrder("GC10_abc")).resolves.toEqual({ status: "PAID", participantId: 900 });
    expect(gateway.getOrder).not.toHaveBeenCalled();
  });

  it("finalizes a paid order with the successful payment's id", async () => {
    gateway.getOrder.mockResolvedValue({ order_status: "PAID", order_amount: 999 });
    gateway.getPayments.mockResolvedValue([
      { payment_status: "FAILED", cf_payment_id: 1 },
      { payment_status: "SUCCESS", cf_payment_id: 2 },
    ]);
    await expect(svc.verifyOrder("GC10_abc")).resolves.toMatchObject({ status: "PAID" });
    expect(gateway.getOrder).toHaveBeenCalledWith("PROD", "GC10_abc");
    expect(repo.claim).toHaveBeenCalledWith("GC10_abc", "2");
  });

  it("uses the keys of the environment the order was made in", async () => {
    repo.order.mockResolvedValue(orderRow({ cf_env: "TEST" }));
    gateway.getOrder.mockResolvedValue({ order_status: "ACTIVE" });
    await svc.verifyOrder("GC10_abc");
    expect(gateway.getOrder).toHaveBeenCalledWith("TEST", "GC10_abc");
  });

  it("flags a paid amount that doesn't match", async () => {
    gateway.getOrder.mockResolvedValue({ order_status: "PAID", order_amount: 1 });
    await expect(svc.verifyOrder("GC10_abc")).resolves.toMatchObject({ status: "PAID_UNREGISTERED" });
    expect(repo.markUnregistered).toHaveBeenCalledWith(
      "GC10_abc",
      "AMOUNT_MISMATCH: expected 999 INR, Cashfree reports 1 INR",
    );
    expect(registration.createRegistration).not.toHaveBeenCalled();
  });

  it("expires a terminated order, and keeps an active one pending", async () => {
    gateway.getOrder.mockResolvedValue({ order_status: "EXPIRED" });
    await expect(svc.verifyOrder("GC10_abc")).resolves.toMatchObject({ status: "FAILED" });
    expect(repo.markExpired).toHaveBeenCalledWith("GC10_abc");
    gateway.getOrder.mockResolvedValue({ order_status: "ACTIVE" });
    await expect(svc.verifyOrder("GC10_abc")).resolves.toMatchObject({ status: "PENDING" });
  });

  it("404s an unknown order with the package's text", async () => {
    repo.order.mockResolvedValue(null);
    await expect(svc.verifyOrder("nope")).rejects.toMatchObject({
      message: "Payment order not found.",
    });
  });
});

describe("processWebhook", () => {
  const delivery = {
    payload: JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: "GC10_abc" } } }),
    signature: "sig",
    timestamp: "1700",
    idempotencyKey: "idem-1",
  };

  it("rejects and logs a missing or bad signature", async () => {
    await expect(svc.processWebhook({ ...delivery, signature: null })).resolves.toBe("REJECTED");
    expect(repo.logWebhook).toHaveBeenLastCalledWith(
      expect.objectContaining({ note: "Missing signature/timestamp header", signatureOk: false }),
    );
    gateway.webhookSigner.mockReturnValue(null);
    await expect(svc.processWebhook(delivery)).resolves.toBe("REJECTED");
    expect(repo.logWebhook).toHaveBeenLastCalledWith(
      expect.objectContaining({ note: "Signature mismatch", idempotencyKey: "idem-1" }),
    );
  });

  it("acknowledges an unknown order without acting on it", async () => {
    gateway.webhookSigner.mockReturnValue("PROD");
    repo.order.mockResolvedValue(null);
    await expect(svc.processWebhook(delivery)).resolves.toBe("OK");
    expect(repo.logWebhook).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderId: "GC10_abc", note: "Unknown order id - ignored", signatureOk: true }),
    );
    expect(gateway.getOrder).not.toHaveBeenCalled();
  });

  it("re-verifies a known order with Cashfree rather than trusting the payload", async () => {
    gateway.webhookSigner.mockReturnValue("PROD");
    repo.order.mockResolvedValue(orderRow());
    gateway.getOrder.mockResolvedValue({ order_status: "ACTIVE" });
    await expect(svc.processWebhook(delivery)).resolves.toBe("OK");
    expect(repo.logWebhook).toHaveBeenLastCalledWith(
      expect.objectContaining({ processed: true, note: "status=PENDING", type: "PAYMENT_SUCCESS_WEBHOOK" }),
    );
  });

  it("throws (so Cashfree retries) when verifying fails", async () => {
    gateway.webhookSigner.mockReturnValue("PROD");
    repo.order.mockResolvedValue(orderRow());
    gateway.getOrder.mockRejectedValue(new Error("network"));
    await expect(svc.processWebhook(delivery)).rejects.toThrow("network");
    expect(repo.logWebhook).toHaveBeenLastCalledWith(
      expect.objectContaining({ processed: false, note: "network" }),
    );
  });
});
