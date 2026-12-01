import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

const { cashfree, currentEnv, expiryMinutes, CashfreeError } = await import("./cashfree");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const sign = (secret: string, timestamp: string, body: string) =>
  createHmac("sha256", secret).update(timestamp + body).digest("base64");

it("tells which environment signed a webhook, or none", () => {
  vi.stubEnv("CASHFREE_PROD_SECRET_KEY", "live-secret");
  vi.stubEnv("CASHFREE_TEST_SECRET_KEY", "test-secret");
  const body = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
  expect(cashfree.webhookSigner(body, sign("live-secret", "1700", body), "1700")).toBe("PROD");
  expect(cashfree.webhookSigner(body, sign("test-secret", "1700", body), "1700")).toBe("TEST");
  // Re-serialised body, other timestamp, other key: all rejected.
  expect(cashfree.webhookSigner(`${body} `, sign("live-secret", "1700", body), "1700")).toBeNull();
  expect(cashfree.webhookSigner(body, sign("live-secret", "1700", body), "1701")).toBeNull();
  expect(cashfree.webhookSigner(body, sign("other", "1700", body), "1700")).toBeNull();
  expect(cashfree.webhookSigner(body, "short", "1700")).toBeNull();
});

it("skips an environment with no secret configured", () => {
  vi.stubEnv("CASHFREE_PROD_SECRET_KEY", undefined);
  vi.stubEnv("CASHFREE_TEST_SECRET_KEY", "test-secret");
  expect(cashfree.webhookSigner("{}", sign("test-secret", "1", "{}"), "1")).toBe("TEST");
});

it("reads CASHFREE_ENV like the package's CF_ENV, defaulting to production", () => {
  vi.stubEnv("CASHFREE_ENV", undefined);
  expect(currentEnv()).toBe("PROD");
  vi.stubEnv("CASHFREE_ENV", "sandbox");
  expect(currentEnv()).toBe("TEST");
  vi.stubEnv("CASHFREE_ENV", " Production ");
  expect(currentEnv()).toBe("PROD");
  vi.stubEnv("CASHFREE_ENV", "staging");
  expect(() => currentEnv()).toThrow("Unknown payment environment.");
});

it("clamps the order expiry to 16–1440 minutes", () => {
  vi.stubEnv("CASHFREE_ORDER_EXPIRY_MINUTES", undefined);
  expect(expiryMinutes()).toBe(30);
  vi.stubEnv("CASHFREE_ORDER_EXPIRY_MINUTES", "5");
  expect(expiryMinutes()).toBe(16);
  vi.stubEnv("CASHFREE_ORDER_EXPIRY_MINUTES", "9999");
  expect(expiryMinutes()).toBe(1440);
});

it("calls Cashfree with the environment's keys and reports its error message", async () => {
  vi.stubEnv("CASHFREE_TEST_APP_ID", "app");
  vi.stubEnv("CASHFREE_TEST_SECRET_KEY", "secret");
  vi.stubEnv("CASHFREE_API_VERSION", "2023-08-01");
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify({ message: "order_id is invalid" }), { status: 400 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const failure = cashfree.getOrder("TEST", "GC1_x");
  await expect(failure).rejects.toThrow(CashfreeError);
  await expect(cashfree.getOrder("TEST", "GC1_x")).rejects.toThrow(
    "Cashfree GET /orders/GC1_x failed (HTTP 400): order_id is invalid",
  );
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://sandbox.cashfree.com/pg/orders/GC1_x");
  expect(init.headers).toMatchObject({
    "x-client-id": "app",
    "x-client-secret": "secret",
    "x-api-version": "2023-08-01",
  });
});

it("names a missing key without revealing any", async () => {
  vi.stubEnv("CASHFREE_PROD_APP_ID", undefined);
  vi.stubGlobal("fetch", vi.fn());
  await expect(cashfree.getOrder("PROD", "x")).rejects.toThrow(
    "Missing config CASHFREE_PROD_APP_ID.",
  );
});
