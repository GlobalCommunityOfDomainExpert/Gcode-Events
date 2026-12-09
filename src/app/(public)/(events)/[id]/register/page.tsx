"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Mail,
  Phone,
  Tag,
  Ticket,
  User,
} from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  Icon,
  Input,
  Link,
} from "@/components/atoms";
import {
  Banner,
  Breadcrumb,
  CheckoutSummary,
  FormField,
  NotFoundState,
  SelectableCard, LoadErrorState } from "@/components/molecules";
import { useEvent } from "@/hooks/use-event";
import { registerForEvent } from "@/lib/api/participants";
import { createPaymentOrder, verifyPaymentOrder } from "@/lib/api/payments";
import { validateCoupon, type CouponQuote } from "@/lib/api/coupons";
import { submitUpiClaim } from "@/lib/api/upi-claims";
import { ApiError } from "@/lib/api/client";
import { syncSession } from "@/lib/api/auth";
import { useSession } from "@/hooks/use-session";
import { isRegistrationOpen, RegistrationCategory } from "@/lib/event";
import {
  loadCashfreeCheckout,
  openCashfreeCheckout,
} from "@/lib/payments/cashfree";
import { watchPaymentOrder } from "@/lib/payments/watch-order";
import { withBasePath } from "@/lib/base-path";
import { RegisterSkeleton } from "./_components/register-skeleton";

type Category = "ATTENDEE" | "PARTICIPANT";

// Cashfree rejects anything that isn't a 10-digit mobile; the backend keeps the
// last 10 digits, so "+91 98765 43210" is fine as typed.
function isValidPhone(value: string): boolean {
  return value.replace(/\D/g, "").length >= 10;
}

type CashfreeOutcome =
  | { kind: "paid"; participantId: number }
  | { kind: "unregistered" }
  | { kind: "pending" };

// Polls verify (idempotent) because Cashfree can take a moment to flip the
// order to PAID after checkout reports success.
async function confirmCashfreeOrder(
  orderId: string,
  { attempts }: { attempts: number },
): Promise<CashfreeOutcome> {
  for (let i = 0; i < attempts; i++) {
    const result = await verifyPaymentOrder(orderId);
    if (result.status === "PAID" && result.participantId) {
      return { kind: "paid", participantId: result.participantId };
    }
    if (result.status === "PAID_UNREGISTERED") return { kind: "unregistered" };
    if (result.status === "FAILED") break;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500));
  }
  return { kind: "pending" };
}

const CASHFREE_UNCONFIRMED_MESSAGE =
  "We're still confirming your payment. If it was deducted, your ticket will be confirmed automatically — check My Events in a few minutes.";

function cashfreeUnregisteredMessage(orderId: string): string {
  return `Your payment was received but we couldn't complete your registration (for example, the event just sold out). You will be refunded — please contact support and quote reference ${orderId}.`;
}

// Registration needs an account. Anyone without a session is sent to sign in
// and comes straight back here (same query string). The page shows who they
// are (read-only, from the account); the phone is optional, to get WhatsApp
// updates — only a paid ticket needs one (Cashfree).
export default function EventRegisterPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { event, status } = useEvent(params.id);
  const session = useSession();
  // useSession is null until the first client render, and a gcode.in sign-in has the cookie but no snapshot yet: ask the server before deciding they are signed out.
  const [sessionChecked, setSessionChecked] = useState(false);

  const [phone, setPhone] = useState("");
  // Kept as free text while typing (see clampQuantity) — clamping on every
  // keystroke snaps a cleared/partial field back to "1", making it
  // impossible to type a second digit.
  const [quantityInput, setQuantityInput] = useState("1");
  const [submitting, setSubmitting] = useState(false);
  // Stops the background payment check if the customer leaves the page.
  const paymentWatch = useRef<AbortController | null>(null);
  useEffect(() => () => paymentWatch.current?.abort(), []);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] =
    useState<CouponQuote | null>(null);
  const [couponError, setCouponError] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const [showUpiClaim, setShowUpiClaim] = useState(false);
  const [utr, setUtr] = useState("");
  const [upiClaimSubmitting, setUpiClaimSubmitting] = useState(false);
  const [upiClaimSubmitted, setUpiClaimSubmitted] = useState(false);
  const [upiClaimError, setUpiClaimError] = useState("");

  // Step 1 (pass-type select) only shows when BOTH categories are enabled —
  // otherwise skip straight to details with whichever one is enabled
  // (unchanged from before this feature when Attendee was the only option).
  // Both categories are independently toggleable by the organizer at any
  // time (wizard, or a runtime open/close control), so this is re-derived
  // from live event state, not assumed fixed for the event's lifetime.
  // A `?category=` param (e.g. from a pass card on the event detail page)
  // means the user already chose — skip the picker even when both are
  // enabled. Only auto-advance once, so the user can still go back to
  // "select" via the picker without this effect snapping them forward again.
  const [step, setStep] = useState<"select" | "details">("details");
  const [category, setCategory] = useState<Category>("ATTENDEE");
  const initializedStep = useRef(false);

  // What quantity/category appliedCoupon was actually priced for — if either
  // changes afterward, the discount is stale until re-applied (derived here
  // rather than reset via an effect, so it never scales a discount that was
  // only validated for a different total).
  const [couponValidatedFor, setCouponValidatedFor] = useState<{
    quantity: number;
    category: Category;
  } | null>(null);

  // Cashfree sends the customer back here with ?cf_order_id=… when checkout
  // redirected instead of staying in the modal (some UPI/bank flows). Finish
  // the registration from there; the backend confirms with Cashfree itself.
  // No cancellation flag on purpose: React StrictMode runs effect → cleanup →
  // effect in dev, and the ref guard makes the second run a no-op, so a
  // cleanup that cancelled the first run's polling would strand it.
  useEffect(() => {
    let live = true;
    syncSession().then(() => live && setSessionChecked(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionChecked || session) return;
    const query = searchParams.toString();
    const back = `/${params.id}/register${query ? `?${query}` : ""}`;
    router.replace(`/sign-in?redirect=${encodeURIComponent(back)}`);
  }, [sessionChecked, session, searchParams, params.id, router]);

  const returnedOrderId = searchParams.get("cf_order_id");
  const handledReturn = useRef(false);
  useEffect(() => {
    if (!returnedOrderId || handledReturn.current) return;
    handledReturn.current = true;
    (async () => {
      setSubmitting(true);
      try {
        const outcome = await confirmCashfreeOrder(returnedOrderId, {
          attempts: 5,
        });
        if (outcome.kind === "paid") {
          router.replace(
            `/${params.id}/registered?pid=${outcome.participantId}`,
          );
          return;
        }
        setError(
          outcome.kind === "unregistered"
            ? cashfreeUnregisteredMessage(returnedOrderId)
            : CASHFREE_UNCONFIRMED_MESSAGE,
        );
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "We couldn't confirm your payment. Please check My Events shortly.",
        );
      } finally {
        setSubmitting(false);
      }
    })();
  }, [returnedOrderId, params.id, router]);

  useEffect(() => {
    if (event && !initializedStep.current) {
      initializedStep.current = true;
      const requested = searchParams.get("category");
      const requestedCategory: Category | null =
        requested === "PARTICIPANT" && event.participantRegistration.enabled
          ? "PARTICIPANT"
          : requested === "ATTENDEE" && event.attendeeRegistration.enabled
            ? "ATTENDEE"
            : null;

      // One-time initialization from the URL's ?category= param (or the
      // fallback pass-picker step) once `event` loads — the ref guard above
      // already prevents this from re-running and fighting the user's own
      // later choice.
      if (requestedCategory) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCategory(requestedCategory);
      } else if (
        event.attendeeRegistration.enabled &&
        event.participantRegistration.enabled
      ) {
        setStep("select");
      } else if (event.participantRegistration.enabled) {
        setCategory("PARTICIPANT");
      }
    }
  }, [event, searchParams]);

  if (status === "loading" || !session) {
    return <RegisterSkeleton />;
  }

  if (!event) {
    return (
      <LoadErrorState
        missing={status === "missing"}
        icon={Compass}
        title="Event not found"
        description="This event doesn't exist."
        actionHref="/"
        actionLabel="Browse Events"
      />
    );
  }

  if (
    !event.attendeeRegistration.enabled &&
    !event.participantRegistration.enabled
  ) {
    return (
      <NotFoundState
        icon={Compass}
        title="Registration Closed"
        description="This event isn't accepting new registrations right now."
        actionHref={`/${event.id}`}
        actionLabel="Back to Event"
      />
    );
  }

  const breadcrumbRow = (
    <div className="flex items-center justify-between gap-3">
      <Breadcrumb
        items={[
          { label: "Events", href: "/" },
          { label: event.type, href: "/" },
          { label: event.title, href: `/${event.id}` },
          { label: "Register" },
        ]}
      />
      <Button
        variant="secondary"
        size="sm"
        onClick={() => router.back()}
        className="shrink-0"
      >
        <Icon icon={ArrowLeft} size="sm" /> Back
      </Button>
    </div>
  );

  const selected: RegistrationCategory =
    category === "PARTICIPANT"
      ? event.participantRegistration
      : event.attendeeRegistration;

  // Whichever is stricter: remaining capacity for the selected category, or
  // this category's own per-booking cap (Attendee and Participant passes
  // now have independent caps). Either may be unset (no limit).
  const maxQuantity = [selected.spotsLeft, selected.maxTicketsPerRegistration]
    .filter((n): n is number => n !== undefined)
    .reduce((min, n) => Math.min(min, n), Infinity);
  const soldOut = maxQuantity <= 0;
  // Deep-linking to ?category=X shouldn't bypass that pass's own window —
  // same check the event detail page uses to grey the pass out.
  const registrationWindowClosed = !isRegistrationOpen(selected);

  function clampQuantity(raw: number): number {
    const n = Number.isFinite(raw) ? Math.trunc(raw) : 1;
    const withMin = Math.max(n, 1);
    return Number.isFinite(maxQuantity)
      ? Math.min(withMin, maxQuantity)
      : withMin;
  }

  const isPaid = selected.price > 0;
  // Cashfree needs a phone for every payer, signed in or not (platform
  // onboarding doesn't collect one), so the field is asked at registration.
  const currentQuantity = clampQuantity(Number(quantityInput));
  const total = selected.price * currentQuantity;
  // A coupon only counts while it's still priced for the current
  // quantity/category — changing either after applying makes it stale
  // rather than silently scaling a discount that was validated elsewhere.
  const couponIsStale =
    appliedCoupon !== null &&
    couponValidatedFor !== null &&
    (couponValidatedFor.quantity !== currentQuantity ||
      couponValidatedFor.category !== category);
  const effectiveCoupon = couponIsStale ? null : appliedCoupon;
  const displayTotal = effectiveCoupon ? effectiveCoupon.finalAmount : total;

  async function handleApplyCoupon() {
    const trimmed = couponCode.trim();
    if (!trimmed) return;
    setApplyingCoupon(true);
    setCouponError("");
    try {
      // Signed in: priced for the session's account.
      const result = await validateCoupon(params.id, {
        code: trimmed,
        quantity: currentQuantity,
        category,
      });
      setAppliedCoupon(result);
      setCouponValidatedFor({ quantity: currentQuantity, category });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(
        err instanceof ApiError ? err.message : "Couldn't apply that coupon.",
      );
    } finally {
      setApplyingCoupon(false);
    }
  }

  async function handleSubmitUpiClaim() {
    const trimmedUtr = utr.trim();
    if (!trimmedUtr) {
      setUpiClaimError("Enter the UTR from your UPI app.");
      return;
    }
    const claimEmail = session?.email ?? "";
    const claimName = session?.fullName ?? "";
    if (!claimEmail || !claimName) {
      setUpiClaimError("Your account has no name or email on file.");
      return;
    }
    setUpiClaimSubmitting(true);
    setUpiClaimError("");
    try {
      await submitUpiClaim(params.id, {
        email: claimEmail,
        fullName: claimName,
        utr: trimmedUtr,
        amountClaimed: displayTotal,
      });
      setUpiClaimSubmitted(true);
    } catch (err) {
      setUpiClaimError(
        err instanceof ApiError ? err.message : "Couldn't submit that claim.",
      );
    } finally {
      setUpiClaimSubmitting(false);
    }
  }

  function submit() {
    const phoneEntered = phone.trim();
    // Optional (WhatsApp updates) — but once typed it has to be a real number,
    // and a paid ticket needs one for the payment provider.
    if (isPaid && !phoneEntered) {
      setFieldErrors({ phone: "Phone number is required for payment." });
    } else if (phoneEntered && !isValidPhone(phoneEntered)) {
      setFieldErrors({ phone: "Enter a valid 10-digit phone number." });
    } else {
      setFieldErrors({});
      if (!agreedToTerms) {
        setError("Please accept the Code of Conduct.");
        return;
      }
      proceed();
      return;
    }
    setError("");
    if (window.matchMedia("(max-width: 767px)").matches) {
      window.setTimeout(() => {
        const input = document.getElementById("phone");
        input?.scrollIntoView({ behavior: "smooth", block: "center" });
        input?.focus({ preventScroll: true });
      }, 0);
    }
  }

  async function proceed() {
    const quantity = clampQuantity(Number(quantityInput));
    setSubmitting(true);
    setError("");
    try {
      if (isPaid) {
        await payWithCashfree(quantity);
      } else {
        // Signed in: the server registers the session's own account.
        const { participantId } = await registerForEvent(params.id, {
          phone: phone.trim() || undefined,
          quantity,
          category,
        });
        router.push(`/${params.id}/registered?pid=${participantId}`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Registration failed. Please try again.",
      );
      setSubmitting(false);
    }
  }

  // Order is created (and later verified) server-side. Nothing the browser
  // reports is trusted: once checkout closes we ask the backend, which asks
  // Cashfree, whether the order is really paid. A closed tab is covered by
  // the backend webhook. A coupon that covers the whole price registers
  // straight away, without checkout.
  async function payWithCashfree(quantity: number) {
    const order = await createPaymentOrder(params.id, {
      phone: phone.trim() || undefined,
      quantity,
      category,
      couponCode: effectiveCoupon ? couponCode.trim() : undefined,
    });

    if (order.free) {
      router.push(`/${params.id}/registered?pid=${order.participantId}`);
      return;
    }

    await loadCashfreeCheckout();
    // Don't rely on checkout reporting back: ask the server alongside it.
    const watch = new AbortController();
    paymentWatch.current = watch;
    const first = await Promise.race([
      openCashfreeCheckout(order.paymentSessionId, order.env).then(
        (checkout) => ({ checkout }),
      ),
      watchPaymentOrder(() => verifyPaymentOrder(order.orderId), {
        signal: watch.signal,
      }).then((decided) => ({ decided })),
    ]).finally(() => watch.abort());

    if ("decided" in first) {
      const { decided } = first;
      // Full page loads, so the checkout window still on screen goes away.
      if (decided?.status === "PAID" && decided.participantId) {
        window.location.assign(
          withBasePath(
            `/${params.id}/registered?pid=${decided.participantId}`,
          ),
        );
      } else if (decided) {
        window.location.assign(
          withBasePath(`/${params.id}/register?cf_order_id=${order.orderId}`),
        );
      } else {
        setSubmitting(false);
        setError(CASHFREE_UNCONFIRMED_MESSAGE);
      }
      return;
    }
    const result = first.checkout;
    // Checkout redirected away (some UPI/bank flows) — the ?cf_order_id return
    // handler finishes the job when the customer comes back.
    if (result.redirect) return;

    // The modal reported success: give Cashfree a few seconds to settle. If it
    // reported an error/dismissal, one check is enough (a payment can still
    // have gone through, which this catches).
    const outcome = await confirmCashfreeOrder(order.orderId, {
      attempts: result.paymentDetails ? 5 : 1,
    });
    if (outcome.kind === "paid") {
      router.push(`/${params.id}/registered?pid=${outcome.participantId}`);
      return;
    }
    setSubmitting(false);
    if (outcome.kind === "unregistered") {
      setError(cashfreeUnregisteredMessage(order.orderId));
    } else if (result.paymentDetails) {
      setError(CASHFREE_UNCONFIRMED_MESSAGE);
    } else {
      setError(
        "Payment was not completed. You have not been charged — please try again.",
      );
    }
  }

  if (
    step === "select" &&
    event.attendeeRegistration.enabled &&
    event.participantRegistration.enabled
  ) {
    const options: { value: Category; data: RegistrationCategory }[] = [
      { value: "ATTENDEE", data: event.attendeeRegistration },
      { value: "PARTICIPANT", data: event.participantRegistration },
    ];
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {breadcrumbRow}
        <div>
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-large text-text-primary min-w-0 font-bold">
              How would you like to join?
            </h1>
            <Link
              href={`/${event.id}?from=register&category=${category}`}
              variant="primary"
              size="sm"
              className="shrink-0 text-primary"
            >
              View More...
            </Link>
          </div>
          <p className="text-small text-text-secondary">
            Select your primary pass type below.
          </p>
        </div>
        <Card padding="md" className="space-y-3">
          {options.map(({ value, data }) => (
            <SelectableCard
              key={value}
              layout="horizontal"
              title={data.label}
              subtitle={data.description || undefined}
              metaItems={[
                { icon: Tag, label: data.priceLabel, tone: "success" as const },
                data.spotsLeft !== undefined
                  ? {
                      icon: Ticket,
                      label: `${data.spotsLeft} left`,
                      tone: "warning" as const,
                    }
                  : undefined,
              ].filter(
                (item): item is NonNullable<typeof item> => item !== undefined,
              )}
              selected={category === value}
              onSelect={() => setCategory(value)}
            />
          ))}
          <Button
            variant="primary"
            className="w-full"
            onClick={() => setStep("details")}
          >
            Confirm Selection <Icon icon={ArrowRight} size="sm" />
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {breadcrumbRow}
      <div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-large text-text-primary min-w-0 font-bold">
            Register for {event.title}
          </h1>
          <Link
            href={`/${event.id}?from=register&category=${category}`}
            variant="primary"
            size="sm"
            className="shrink-0 text-primary"
          >
            View More...
          </Link>
        </div>
        <p className="text-small text-text-secondary">
          {event.date} · {event.time} · {event.location}
        </p>
      </div>

      {error && <Banner tone="danger">{error}</Banner>}

      {registrationWindowClosed ? (
        <Banner tone="danger">
          Registration for {selected.label} isn&apos;t open right now.
        </Banner>
      ) : soldOut ? (
        <Banner tone="danger">
          This event is sold out — no spots remaining.
        </Banner>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <Card padding="md" className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Name" htmlFor="account-name">
                  <Input
                    id="account-name"
                    icon={User}
                    value={session.fullName}
                    readOnly
                    disabled
                  />
                </FormField>
                <FormField label="Email Address" htmlFor="account-email">
                  <Input
                    id="account-email"
                    type="email"
                    icon={Mail}
                    value={session.email ?? ""}
                    readOnly
                    disabled
                  />
                </FormField>
              </div>
              <FormField
                label="Phone Number"
                htmlFor="phone"
                required={isPaid}
                hint={
                  isPaid
                    ? "Needed by the payment provider. We can also send WhatsApp updates to it."
                    : "Optional. Add it to get WhatsApp updates about this event."
                }
                error={fieldErrors.phone}
              >
                <Input
                  id="phone"
                  type="tel"
                  icon={Phone}
                  value={phone}
                  error={!!fieldErrors.phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (e.target.value.trim())
                      setFieldErrors((prev) => ({ ...prev, phone: "" }));
                  }}
                  placeholder="9876543210"
                />
              </FormField>
              {maxQuantity !== 1 && (
                <FormField
                  label="Number of Tickets"
                  htmlFor="quantity"
                  hint={
                    Number.isFinite(maxQuantity)
                      ? `Up to ${maxQuantity} available.`
                      : undefined
                  }
                >
                  <Input
                    id="quantity"
                    type="number"
                    icon={Ticket}
                    min={1}
                    max={Number.isFinite(maxQuantity) ? maxQuantity : undefined}
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(e.target.value)}
                    onBlur={() =>
                      setQuantityInput(
                        String(clampQuantity(Number(quantityInput))),
                      )
                    }
                  />
                </FormField>
              )}
            </Card>

            <Card padding="md">
              <Checkbox
                id="agree-terms"
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                label="I understand that my personal information will be used only for the administration of this event & will be governed under the DPDP act compliances of gcode.in"
              />
            </Card>
          </div>

          <div className="space-y-3">
            {isPaid && (
              <Card padding="md" className="space-y-2">
                <FormField label="Coupon code" htmlFor="coupon-code-input">
                  <div className="flex gap-2">
                    <Input
                      id="coupon-code-input"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="SAVE20"
                      disabled={applyingCoupon || !!effectiveCoupon}
                    />
                    {effectiveCoupon ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponValidatedFor(null);
                          setCouponCode("");
                        }}
                      >
                        Remove
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={!couponCode.trim() || applyingCoupon}
                        onClick={handleApplyCoupon}
                      >
                        {applyingCoupon ? "Checking…" : "Apply"}
                      </Button>
                    )}
                  </div>
                </FormField>
                {couponError && (
                  <p className="text-small text-danger">{couponError}</p>
                )}
                {couponIsStale && (
                  <p className="text-small text-warning">
                    Ticket count changed — re-apply the coupon.
                  </p>
                )}
                {effectiveCoupon && (
                  <p className="text-small text-success">
                    Coupon applied —{" "}
                    {effectiveCoupon.finalAmount === 0
                      ? "your registration is free!"
                      : `₹${effectiveCoupon.originalAmount - effectiveCoupon.finalAmount} off`}
                  </p>
                )}
              </Card>
            )}

            <CheckoutSummary
              items={[
                { label: "Event", value: event.title },
                {
                  label: "Pass Type",
                  value: `${quantityInput}x ${selected.label}`,
                },
                ...(effectiveCoupon
                  ? [
                      {
                        label: `Coupon (${couponCode.trim()})`,
                        value: `-₹${effectiveCoupon.originalAmount - effectiveCoupon.finalAmount}`,
                      },
                    ]
                  : []),
              ]}
              total={`₹${displayTotal}`}
              actionLabel={
                isPaid
                  ? displayTotal === 0
                    ? "Register for Free"
                    : "Pay & Register"
                  : "Complete Registration"
              }
              onAction={submit}
              processing={submitting}
            />

            {isPaid && (
              <Card padding="md" className="space-y-2">
                {upiClaimSubmitted ? (
                  <Banner tone="success">
                    Claim submitted — you&apos;ll be registered once the
                    organizer confirms your payment.
                  </Banner>
                ) : showUpiClaim ? (
                  <div className="space-y-2">
                    <FormField
                      label="UPI transaction reference (UTR)"
                      htmlFor="utr"
                    >
                      <Input
                        id="utr"
                        value={utr}
                        onChange={(e) => setUtr(e.target.value)}
                        placeholder="e.g. 123456789012"
                        disabled={upiClaimSubmitting}
                      />
                    </FormField>
                    {upiClaimError && (
                      <p className="text-small text-danger">{upiClaimError}</p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={upiClaimSubmitting}
                        onClick={handleSubmitUpiClaim}
                      >
                        {upiClaimSubmitting ? "Submitting…" : "Submit Claim"}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowUpiClaim(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="text-small text-text-secondary underline"
                    onClick={() => setShowUpiClaim(true)}
                  >
                    Already paid via UPI QR at the venue?
                  </button>
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
