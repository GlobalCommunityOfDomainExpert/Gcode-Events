"use client";

import { useRef, useState } from "react";
import {
  Bug,
  CheckCircle2,
  ChevronRight,
  ImagePlus,
  Lightbulb,
  MessageSquare,
  Star,
  type LucideIcon,
} from "lucide-react";
import { Button, Icon, Input, Textarea } from "@/components/atoms";
import { FormField } from "./form-field";
import { Banner } from "./banner";
import { Modal } from "./modal";
import { ApiError } from "@/lib/api/client";
import { submitFeedback } from "@/lib/api/feedback";
import { uploadImage } from "@/lib/api/uploads";

type FeedbackType = "BUG" | "IDEA" | "GENERAL";

const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

const OPTIONS: {
  type: FeedbackType;
  icon: LucideIcon;
  title: string;
  hint: string;
}[] = [
  { type: "BUG", icon: Bug, title: "Something isn’t working", hint: "Report an issue or bug" },
  { type: "IDEA", icon: Lightbulb, title: "I have an idea", hint: "Suggest a new feature" },
  { type: "GENERAL", icon: MessageSquare, title: "General feedback", hint: "Share your thoughts" },
];

const FORM_TITLE: Record<FeedbackType, string> = {
  BUG: "Something isn’t working?",
  IDEA: "Share your idea",
  GENERAL: "General feedback",
};

const FORM_INTRO: Record<FeedbackType, string> = {
  BUG: "Let us know what happened. Your report helps us improve the experience for everyone.",
  IDEA: "Tell us what would make gCode better for you.",
  GENERAL: "Tell us what you think, good or bad.",
};

export interface FeedbackDialogProps {
  open: boolean;
  onClose: () => void;
}

/** Account-menu feedback: pick a kind, fill a short form, see a thank-you. Page URL and browser details are attached automatically. */
export function FeedbackDialog({ open, onClose }: FeedbackDialogProps) {
  const [type, setType] = useState<FeedbackType | null>(null);
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  const [expected, setExpected] = useState("");
  const [rating, setRating] = useState(0);
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Opening the dialog again always starts clean.
  function close() {
    onClose();
    setType(null);
    setSubject("");
    setDetails("");
    setExpected("");
    setRating(0);
    setScreenshot(null);
    setErrors({});
    setError("");
    setDone(false);
  }

  function pickScreenshot(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) {
      setErrors((prev) => ({ ...prev, screenshot: "Use a PNG or JPG image." }));
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setErrors((prev) => ({ ...prev, screenshot: "The image must be under 5 MB." }));
      return;
    }
    setErrors((prev) => ({ ...prev, screenshot: "" }));
    setScreenshot(file);
  }

  async function submit() {
    if (!type) return;
    const next: Record<string, string> = {};
    if (type === "BUG") {
      if (subject.trim().length < 3) next.subject = "Tell us what you were trying to do.";
      if (details.trim().length < 5) next.details = "Tell us what happened instead.";
    } else if (type === "IDEA") {
      if (subject.trim().length < 3) next.subject = "Describe your idea in a line.";
    } else if (details.trim().length < 3) {
      next.details = "Write a few words of feedback.";
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setError("");
    try {
      const screenshotUrl =
        type === "BUG" && screenshot
          ? await uploadImage(screenshot, "feedback")
          : undefined;
      await submitFeedback({
        type,
        subject: subject.trim() || undefined,
        details: details.trim() || undefined,
        expected: type === "BUG" ? expected.trim() || undefined : undefined,
        rating: type === "GENERAL" && rating > 0 ? rating : undefined,
        screenshotUrl,
        pageUrl: window.location.href.slice(0, 1000),
        userAgent: navigator.userAgent.slice(0, 500),
        viewport: `${window.innerWidth}x${window.innerHeight}`,
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Couldn’t send your feedback. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <Modal open={open} onClose={close} size="wide">
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <Icon icon={CheckCircle2} className="text-success h-12 w-12" />
          <h3 className="text-large text-text-primary font-semibold">
            Thanks for helping us improve!
          </h3>
          <p className="text-small text-text-secondary">
            We’ve received your feedback. Your input helps make gCode better for everyone.
          </p>
          <Button variant="primary" onClick={close} className="mt-2 w-full">
            Close
          </Button>
        </div>
      </Modal>
    );
  }

  if (!type) {
    return (
      <Modal open={open} onClose={close} size="wide" title="Help us improve gCode">
        <p className="text-small text-text-secondary mb-3">
          Choose what you’d like to share:
        </p>
        <ul className="space-y-1">
          {OPTIONS.map((option) => (
            <li key={option.type}>
              <button
                type="button"
                onClick={() => setType(option.type)}
                className="hover:bg-bg-light focus-visible:ring-primary flex w-full items-center gap-3 rounded-md p-3 text-left focus-visible:ring-2 focus-visible:outline-none"
              >
                <Icon icon={option.icon} className="text-primary shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="text-body text-text-primary block font-medium">
                    {option.title}
                  </span>
                  <span className="text-small text-text-secondary block">
                    {option.hint}
                  </span>
                </span>
                <Icon icon={ChevronRight} size="sm" className="text-text-secondary shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="wide"
      title={FORM_TITLE[type]}
      footer={
        <>
          <Button variant="secondary" onClick={() => setType(null)} disabled={submitting}>
            Back
          </Button>
          <Button variant="primary" onClick={submit} disabled={submitting}>
            {submitting ? "Sending…" : "Submit Feedback"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-small text-text-secondary">{FORM_INTRO[type]}</p>
        {error && <Banner tone="danger">{error}</Banner>}

        {type === "BUG" && (
          <FormField label="What were you trying to do?" htmlFor="fb-subject" required error={errors.subject}>
            <Input
              id="fb-subject"
              value={subject}
              maxLength={200}
              error={!!errors.subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="E.g. Register for an event…"
            />
          </FormField>
        )}
        {type === "IDEA" && (
          <FormField label="Your idea in a line" htmlFor="fb-subject" required error={errors.subject}>
            <Input
              id="fb-subject"
              value={subject}
              maxLength={200}
              error={!!errors.subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="E.g. Reminders before an event starts"
            />
          </FormField>
        )}
        {type === "GENERAL" && (
          <FormField label="How is your experience?" htmlFor="fb-rating">
            <div id="fb-rating" role="radiogroup" aria-label="Rating" className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  onClick={() => setRating(rating === n ? 0 : n)}
                  className="focus-visible:ring-primary rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                >
                  <Icon
                    icon={Star}
                    className={n <= rating ? "fill-warning text-warning" : "text-border-light"}
                  />
                </button>
              ))}
            </div>
          </FormField>
        )}

        <FormField
          label={
            type === "BUG"
              ? "What happened instead?"
              : type === "IDEA"
                ? "Tell us more (optional)"
                : "Your feedback"
          }
          htmlFor="fb-details"
          required={type !== "IDEA"}
          error={errors.details}
        >
          <Textarea
            id="fb-details"
            rows={3}
            maxLength={4000}
            error={!!errors.details}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={type === "BUG" ? "Describe what went wrong…" : "Write here…"}
          />
        </FormField>

        {type === "BUG" && (
          <>
            <FormField label="What did you expect to happen? (optional)" htmlFor="fb-expected">
              <Input
                id="fb-expected"
                value={expected}
                maxLength={2000}
                onChange={(e) => setExpected(e.target.value)}
                placeholder="Tell us what you expected…"
              />
            </FormField>
            <FormField label="Attach a screenshot (optional)" htmlFor="fb-screenshot" error={errors.screenshot}>
              <input
                ref={fileRef}
                id="fb-screenshot"
                type="file"
                accept="image/png,image/jpeg"
                className="sr-only"
                onChange={(e) => {
                  pickScreenshot(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="border-border-light hover:border-border-hover text-small text-text-secondary focus-visible:ring-primary flex w-full items-center justify-center gap-2 rounded-md border border-dashed px-3 py-3 focus-visible:ring-2 focus-visible:outline-none"
              >
                <Icon icon={ImagePlus} size="sm" />
                {screenshot ? screenshot.name : "Upload screenshot · PNG, JPG (max 5 MB)"}
              </button>
              {screenshot && (
                <button
                  type="button"
                  onClick={() => setScreenshot(null)}
                  className="text-small text-text-secondary self-start underline"
                >
                  Remove screenshot
                </button>
              )}
            </FormField>
          </>
        )}

        <p className="text-small text-text-secondary">
          Page URL, browser and device info will be included automatically.
        </p>
      </div>
    </Modal>
  );
}
