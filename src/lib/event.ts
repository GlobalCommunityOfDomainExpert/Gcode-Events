// Event type names come from the backend's event-types lookup, not a
// fixed set — so this is a plain string, not a literal union.
export type EventType = string;

type Tone = "primary" | "success" | "warning" | "danger" | "neutral";

// Styling only known for these names; anything else falls back to neutral.
const KNOWN_EVENT_TYPE_TONE: Record<string, Tone> = {
  Hackathon: "primary",
  "Expert AMA": "warning",
  Webinar: "success",
  Ideathon: "danger",
  "Community Meetup": "neutral",
  Fest: "primary",
  "Charity Event": "success",
};

const KNOWN_EVENT_TYPE_BORDER_CLASS: Record<string, string> = {
  Hackathon: "border-l-primary",
  "Expert AMA": "border-l-warning",
  Webinar: "border-l-success",
  Ideathon: "border-l-danger",
  "Community Meetup": "border-l-border-hover",
  Fest: "border-l-primary",
  "Charity Event": "border-l-success",
};

export function eventTypeTone(type: EventType): Tone {
  return KNOWN_EVENT_TYPE_TONE[type] ?? "neutral";
}

export function eventTypeBorderClass(type: EventType): string {
  return KNOWN_EVENT_TYPE_BORDER_CLASS[type] ?? "border-l-border-hover";
}

export function priceTone(price: string): Tone {
  return price === "Free" ? "success" : "neutral";
}

export function formatDateBadge(date: string): { day: string; month: string } {
  const [day, month] = date.split(" ");
  return { day, month: month.toUpperCase() };
}

// Backed by EVENT_TIMELINE table.
export interface EventTimelineItem {
  date: string; // yyyy-mm-dd
  time: string;
  endTime?: string;
  title: string;
  description: string;
  location?: string;
  dayLabel?: string; // EVENT_TIMELINE.DAY_LABEL — custom day name, blank = "Day N"
}

// GCODE_EVENT_FAQS (contract-only) — organizer-written question + answer,
// shown on the public page and offered in "Ask a question" before sending.
// Co-branding (GCODE_EVENT_PARTNERS): brands shown with the organizer on the
// event page, e.g. "Presented by KAY KOY | Powered by GCODE".
export interface EventPartner {
  name: string;
  role: string; // "Powered by", "In association with", "Venue partner"…
  logoUrl?: string;
  url?: string;
  about?: string; // one line, shown in the host card for the lead brand
}

export interface EventFaq {
  question: string;
  answer: string;
}

// No backend table for social links yet — adapter never sets this.
export interface EventSocialLink {
  platform: string;
  url: string;
}

// Backed by GCODE_EVENT_QUESTION_OPTIONS. One selectable answer for a
// RADIO/CHECKBOX question.
export interface EventQuestionOption {
  id: string;
  label: string;
  settingId?: number;
  advancedOptions: EventQuestionOption[];
  advancedEnabled: boolean;
  advancedRequired: boolean;
}

// Backed by GCODE_EVENT_QUESTIONS. An organizer-authored question shown on
// the additional-info page. Each question picks its own audience via
// appliesTo — individually, not one shared page-wide setting.
export interface EventQuestion {
  id: string;
  prompt: string;
  type: "TEXT" | "RADIO" | "CHECKBOX";
  required: boolean;
  allowOther: boolean;
  appliesTo: "ATTENDEE" | "PARTICIPANT";
  sortOrder: number;
  // Empty for TEXT questions.
  options: EventQuestionOption[];
}

// Backed by GCODE_EVENT_ROUND_RUBRICS — contract-only, same as EventRound
// below. One scored criterion within a round's judging rubric (e.g.
// "Creativity" out of 10).
export interface RubricCriterion {
  id: string;
  label: string;
  maxScore: number;
}

// Backed by GCODE_EVENT_ROUNDS. An organizer-configured stage within an
// event (e.g. "Round 1: Audition"), with its own mode.
export interface EventRound {
  id: string;
  name: string;
  description: string;
  mode: "Online" | "Offline";
  rubric: RubricCriterion[];
  // 0/undefined = auto-shortlist disabled for this round.
  shortlistCount?: number;
  startTime?: string | null;
  endTime?: string | null;
  sortOrder: number;
  // Blend weights for this round's live final score (judge rubric average
  // vs audience rating average) — only meaningful for whichever round
  // resolves as "the" live round, see resolveLiveRound in lib/rounds.ts.
  // Only relevant when both scoring toggles below are on for an Offline
  // round; otherwise blendedFinalScore falls back to whichever single
  // source is active regardless of the weight values.
  judgeWeight: number;
  audienceWeight: number;
  // Offline-round-only toggles (Online judge scoring via rubric is always
  // on, no toggle). judgeScoringEnabled can be true with an empty rubric
  // only transiently while editing — the wizard enforces at least one
  // criterion before it can be saved on. Both false = this round has no
  // scoring mechanism at all; decisions stay fully manual, no rank to go by.
  judgeScoringEnabled: boolean;
  audienceScoringEnabled: boolean;
}

// Backed by GCODE_EVENT_PANELISTS. Not a global account role — any
// signed-in user can be invited as a judging panelist for a specific event,
// same event-scoped-assignment shape as EventRound above. userId is unset
// until the invitee accepts (they may not have an account yet at invite
// time).
export interface EventPanelist {
  id: string;
  eventId: string;
  userId?: string;
  invitedEmail: string;
  status: "INVITED" | "ACCEPTED" | "DECLINED";
  invitedOn: string;
  respondedOn?: string | null;
}

// Backed by GCODE_COUPONS (contract-only, see docs/sql/coupons/).
// Event-scoped discount code, organizer-managed — computedStatus is derived
// server-side (expired/exhausted/inactive/active) so the UI never has to
// re-derive it from valid_from/valid_to/redemption_count itself.
export interface Coupon {
  id: string;
  eventId: string;
  code: string;
  discountType: "PERCENT" | "FIXED";
  discountValue: number;
  maxRedemptions?: number;
  redemptionCount: number;
  validFrom?: string;
  validTo?: string;
  isActive: boolean;
  createdOn: string;
  computedStatus: "ACTIVE" | "INACTIVE" | "EXPIRED" | "SCHEDULED" | "EXHAUSTED";
}

// Backed by GCODE_UPI_PAYMENT_CLAIMS (contract-only, see docs/sql/coupons/).
// Self-reported offline UPI QR payment, pending organizer confirmation
// against their own bank settlement — not a verified payment.
export interface UpiClaim {
  id: string;
  eventId: string;
  email: string;
  fullName: string;
  utr: string;
  amountClaimed: number;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  submittedOn: string;
  reviewedBy?: string;
  reviewedOn?: string;
  participantId?: string;
}

// Backed by EVENT_STATUS lookup table — fixed lifecycle, not open-ended.
export type EventStatus =
  | "DRAFT"
  | "APPROVAL_PENDING"
  | "OPEN"
  | "REGISTRATION_CLOSED"
  | "ONGOING"
  | "COMPLETED"
  | "CANCELLED";

// One of the signed-in user's own registrations, joined to its event —
// backed by GCODE_EVENT_PARTICIPANTS_API.list_by_user.
export interface MyTicket {
  participantId: string;
  eventId: string;
  title: string;
  type: EventType;
  mode: "Online" | "In-Person" | "Hybrid";
  status?: EventStatus;
  date: string;
  time: string;
  location: string;
  coverImageUrl?: string;
  cardImageUrl?: string; // 16:7 card image (EventListItem.card_image_url)
  price: "Free" | string;
  quantity: number;
  amountPaid?: number;
  appliedOn: string;
  category: "Attendee" | "Participant";
}

// One of the event's two registration categories (Attendee / Participant).
// Both blocks always exist now — `enabled` is what the organizer toggles,
// independently and at any time (wizard, or a runtime open/close control on
// the organizer's event page), including after registration_deadline has
// passed. A disabled category still carries its historical registeredCount;
// it's just not offered on the register page.
export interface RegistrationCategory {
  enabled: boolean; // organizer toggle — can flip any time, not locked by registration_deadline
  label: string; // organizer text, falls back to "Attendee"/"Participant"
  description: string; // organizer text, falls back to ""
  price: number;
  priceLabel: "Free" | string;
  capacity?: number;
  registeredCount: number;
  spotsLeft?: number;
  maxTicketsPerRegistration?: number; // organizer cap per single booking, unset = no cap
  registrationCloses: string; // this category's own deadline, falls back to the event's start_date
  registrationDeadlineIso?: string | null; // raw ISO for computing "days left"
  registrationOpensIso?: string | null; // raw ISO — unset = open immediately, no start gate
}

// A pass can be organizer-enabled but still outside its own booking window
// (before registrationOpensIso, or after registrationDeadlineIso) — this is
// what the register page/event page use to grey out a pass without hiding
// it, instead of the organizer's `enabled` toggle (which only means "offered
// at all", not "bookable right now").
export function isRegistrationOpen(
  category: RegistrationCategory,
  now: Date = new Date(),
): boolean {
  if (category.registrationOpensIso) {
    if (now < new Date(category.registrationOpensIso)) return false;
  }
  if (category.registrationDeadlineIso) {
    if (now > new Date(category.registrationDeadlineIso)) return false;
  }
  return true;
}

// `now` is required (no Date.now() default) so callers must supply a
// trusted, server-anchored clock (see useServerNow) instead of silently
// falling back to the visiting browser's own — possibly wrong — clock.
export function hasEventEnded(
  event: Pick<Event, "endDateIso">,
  now: Date,
): boolean {
  if (!event.endDateIso) return false;
  return now > new Date(event.endDateIso);
}

const IST = "Asia/Kolkata";

// "Sunday" — weekday of an ISO timestamp in IST, for the event card's date line.
export function formatWeekday(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    timeZone: IST,
  }).format(new Date(iso));
}

// "12:00 PM – 2:00 PM" (IST). Single time when end is missing or equal.
export function formatTimeRange(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): string {
  if (!startIso) return "";
  const fmt = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: IST,
  });
  const start = fmt.format(new Date(startIso));
  if (!endIso) return start;
  const end = fmt.format(new Date(endIso));
  return end === start ? start : `${start} – ${end}`;
}

// Google Calendar "add event" link for an event (UTC, YYYYMMDDTHHMMSSZ).
// Offered after booking (registered page) — before booking, "I'm interested"
// covers the remind-me need.
export function googleCalendarUrl(
  event: Pick<
    Event,
    "title" | "location" | "mode" | "summary" | "startDateIso" | "endDateIso"
  >,
): string | undefined {
  if (!event.startDateIso) return undefined;
  const stamp = (iso: string) =>
    new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${stamp(event.startDateIso)}/${stamp(event.endDateIso ?? event.startDateIso)}`,
    location: event.mode === "Online" ? "Online" : event.location,
    details: event.summary ?? "",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// One day/stage of a hybrid event (Day 1 online, Day 2 at the venue…).
export interface EventStage {
  label: string;
  date: string; // yyyy-mm-dd, "" = to be announced
  endDate?: string; // yyyy-mm-dd, only when the day spans several dates
  time: string; // HH:mm, "" = TBD
  mode: "Online" | "In-Person" | "Both";
  link?: string; // online/both — absent = nothing to join live
  venue?: string; // in person only — absent = the event's venue
  /** auto = join/directions from the format, submit = entry page, link = own URL. */
  cta: "auto" | "submit" | "link";
  ctaLabel?: string; // organizer wording for the day's main button
  ctaUrl?: string;
}

export interface EventOrganizer {
  name: string; // backed by EventDetail.createdBy; falls back to "GCODE Team"
  title: string; // no backend column — adapter hardcodes "Organizer"
  verified: boolean; // no backend column — adapter hardcodes false
  eventsHosted: number; // no backend column — adapter hardcodes 0
  attendees: number; // no backend column — adapter hardcodes 0
}

export interface Event {
  id: string; // EventSummary.id
  title: string; // EventSummary.title
  type: EventType; // EventSummary.eventTypeId, resolved via the event-types lookup
  mode: "Online" | "In-Person" | "Hybrid"; // EventSummary.modeOfEventId, resolved via the modes lookup
  status?: EventStatus; // EventSummary.statusId, resolved via EVENT_STATUS lookup
  price: "Free" | string; // derived from EventSummary.ticketPrice
  priceAmount?: number; // EventSummary.ticketPrice
  date: string; // derived from EventSummary.startDate
  time: string; // derived from EventSummary.startDate
  location: string; // derived from EventSummary.city + address
  registeredCount: number; // EventSummary.registeredCount — live SUM(quantity) from GCODE_EVENT_PARTICIPANTS
  complimentaryCount?: number; // free speaker tickets within registeredCount
  interestedCount?: number; // EventDetail.interestedCount — distinct emails who clicked "I'm Interested"
  spotsLeft?: number; // max_attendees - registeredCount
  capacity?: number; // EventSummary.maxAttendees
  attendeeRegistration: RegistrationCategory; // always present, mirrors price/priceAmount/capacity/spotsLeft/registeredCount above; .enabled toggleable by the organizer
  participantRegistration: RegistrationCategory; // always present too — check .enabled, not presence, to see if the organizer has turned it on
  featured?: boolean; // EventSummary.isFeatured
  maxTicketsPerRegistration?: number; // EventDetail.maxTicketsPerRegistration — organizer cap per single booking, unset = no cap
  is_featured?: boolean; // EventSummary.isFeatured
  registrationCloses: string; // EventDetail.registrationDeadline, falls back to start_date
  registrationDeadlineIso?: string | null; // EventDetail.registrationDeadline, raw ISO for computing "days left"
  duration: string; // derived from start_date/end_date span, or the timeline's own span as fallback
  endDateIso?: string | null; // EventSummary.endDate, falls back to start_date — raw ISO for hasEventEnded()
  startDateIso?: string | null; // EventSummary.startDate — raw ISO for weekday / time-range display
  summary?: string; // EventDetail.summary — one-line pitch shown on event cards
  durationText?: string; // EventDetail.durationText — organizer's free-text duration (e.g. "3 hours"), used as a display fallback when time is TBD
  teamSize: string; // no backend column — adapter hardcodes ""
  certificate: boolean; // no backend column — adapter hardcodes false
  description: string[]; // EventDetail.description (detail fetch only), wrapped in array
  timeline: EventTimelineItem[]; // EVENT_TIMELINE rows — adapter hardcodes [] for now
  stages: EventStage[]; // EVENTS.STAGES_JSON — hybrid days/stages, [] when unset
  rounds: EventRound[]; // GCODE_EVENT_ROUNDS rows — contract-only as of 2026-07-25, adapter hardcodes [] until the table exists
  organizer: EventOrganizer; // see EventOrganizer — only .name is backed
  organizerId?: string; // EventDetail.organizerId — owner check for the manage bar
  terms: string[]; // EventDetail.terms, split on newline — falls back to DEFAULT_TERMS when blank
  eligibility: string[]; // EventDetail.eligibility, split on newline — falls back to DEFAULT_ELIGIBILITY when blank
  tags?: string[]; // EventDetail.categories (detail fetch only)
  partners?: EventPartner[]; // GCODE_EVENT_PARTNERS, served at /events/:id/partners; first = lead
  faqs?: EventFaq[]; // GCODE_EVENT_FAQS — contract-only, served at /events/:id/faqs
  socialLinks?: EventSocialLink[]; // no backend column — adapter never sets this
  coverImageUrl?: string; // EventSummary.coverImageUrl
  cardImageUrl?: string; // EventSummary.cardImageUrl — cards and the phone event page use it, cover when empty
  mediaUrls?: string[]; // EventSummary.bannerImageUrl, wrapped in array
  participationLink?: string; // EventSummary.participationLink — column exists, not yet mapped in adapter
  // Contract-only — EVENTS has no RATING_MODE column yet as of 2026-07-21.
  // Missing/undefined -> "Competitive", same degrade convention as
  // status/mode above, so every event keeps today's 0-10 rating behavior
  // until an organizer opts into Casual (unlimited emoji taps).
  ratingMode: "Competitive" | "Casual";
  // EventDetail.audio_recording_enabled — gates the audio section on the
  // public additional-info page. Missing/undefined -> true, same degrade
  // convention as ratingMode above.
  audioRecordingEnabled: boolean;
  // EventDetail.audio_recording_applies_to — which registration category
  // the audio section is asked of, individually. Missing/undefined ->
  // "PARTICIPANT", matching the section's prior hardcoded PARTICIPANT-only
  // behavior.
  audioRecordingAppliesTo: "ATTENDEE" | "PARTICIPANT";
  // Organizer-authored custom questions (detail fetch only, same as
  // description/timeline/rounds above) — adapter hardcodes [] on a list-item
  // fetch, since /events (list) never returns them. Each question carries
  // its own appliesTo, so filter by category at the call site rather than
  // gating the array as a whole.
  questions: EventQuestion[];
  advancedAdditionalQuestionsEnabled: boolean;
}
