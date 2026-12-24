import { describe, expect, it, vi } from "vitest";
import { watchPaymentOrder } from "./watch-order";

const pending = { status: "PENDING" as const, participantId: null };
const paid = { status: "PAID" as const, participantId: 7 };

describe("watchPaymentOrder", () => {
  it("keeps asking through pending answers and failures until decided", async () => {
    const verify = vi
      .fn()
      .mockResolvedValueOnce(pending)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(paid);
    await expect(
      watchPaymentOrder(verify, {
        signal: new AbortController().signal,
        intervalMs: 1,
      }),
    ).resolves.toEqual(paid);
    expect(verify).toHaveBeenCalledTimes(3);
  });

  it("stops without asking once aborted", async () => {
    const verify = vi.fn();
    const abort = new AbortController();
    const result = watchPaymentOrder(verify, {
      signal: abort.signal,
      intervalMs: 10_000,
    });
    abort.abort();
    await expect(result).resolves.toBeNull();
    expect(verify).not.toHaveBeenCalled();
  });

  it("gives up after the timeout", async () => {
    await expect(
      watchPaymentOrder(async () => pending, {
        signal: new AbortController().signal,
        intervalMs: 5,
        timeoutMs: 20,
      }),
    ).resolves.toBeNull();
  });
});
