import type { PaymentVerification } from "@/lib/api/payments";

// Asks the server about an order until it's decided, independently of the
// checkout window. On phones, paying in a UPI app and coming back can leave
// checkout open forever without ever reporting the result.
// Resolves null if still undecided after `timeoutMs`, or once aborted.
export async function watchPaymentOrder(
  verify: () => Promise<PaymentVerification>,
  {
    signal,
    intervalMs = 4000,
    timeoutMs = 15 * 60 * 1000,
  }: { signal: AbortSignal; intervalMs?: number; timeoutMs?: number },
): Promise<PaymentVerification | null> {
  const deadline = Date.now() + timeoutMs;
  while (!signal.aborted && Date.now() < deadline) {
    await pause(intervalMs, signal);
    if (signal.aborted) break;
    try {
      const result = await verify();
      if (result.status !== "PENDING") return result;
    } catch {
      // Offline or a server blip: ask again next round.
    }
  }
  return null;
}

// Waits, cut short by an abort or by the customer returning to this tab.
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const page = typeof document === "undefined" ? null : document;
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      page?.removeEventListener("visibilitychange", onVisible);
      resolve();
    };
    const onVisible = () => {
      if (page?.visibilityState === "visible") done();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
    page?.addEventListener("visibilitychange", onVisible);
  });
}
