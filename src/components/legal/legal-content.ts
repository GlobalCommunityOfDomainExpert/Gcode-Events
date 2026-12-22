// GCODE legal documents: Terms & Conditions, Privacy Policy, Refund & Cancellation Policy.
// One copy of this file lives in each GCODE app (gcode.in, Events, Advisory) so the three read the same; keep them in step.
// The text started as the GCODE Events policies; `brand` and `site` name the app a copy is served from.

/** A paragraph (string) or a bulleted list (string[]). Strings may hold inline links written as [text](href). */
export type LegalBlock = string | string[];

export interface LegalSection {
  /** Omitted for the opening paragraphs. */
  title?: string;
  blocks: LegalBlock[];
}

export interface LegalDoc {
  slug: LegalSlug;
  /** Short name for tabs and links. */
  label: string;
  title: string;
  summary: string;
  lastUpdated: string;
  sections: LegalSection[];
}

export type LegalSlug =
  "terms-and-conditions" | "privacy-policy" | "refund-policy";

export interface LegalBrand {
  /** How the documents name the platform, e.g. "GCODE" or "GCODE Events". */
  brand: string;
  /** The public address the documents cite, e.g. "https://gcode.in". */
  site: string;
}

export const LEGAL_EMAIL = "connect@gcode.in";
export const LEGAL_OPERATOR = "Gig Eco Marketplace Private Limited";
const UPDATED = "03 October 2026";
const CONTACT = `[Contact Us](mailto:${LEGAL_EMAIL})`;

/** Tab order. */
export const LEGAL_SLUGS: LegalSlug[] = [
  "terms-and-conditions",
  "privacy-policy",
  "refund-policy",
];

export function getLegalDoc(
  slug: LegalSlug,
  { brand: b, site }: LegalBrand,
): LegalDoc {
  const siteLink = `[${site}](${site})`;
  switch (slug) {
    case "terms-and-conditions":
      return {
        slug,
        label: "Terms & Conditions",
        title: "Terms & Conditions",
        summary: `The terms that apply when you use ${b}, register for an event or purchase a ticket.`,
        lastUpdated: UPDATED,
        sections: [
          {
            blocks: [
              `Welcome to ${b}. By accessing or using ${siteLink}, registering for an event or purchasing an event ticket, you agree to these Terms & Conditions.`,
              "If you do not agree with these terms, please do not use the platform or register for an event.",
            ],
          },
          {
            title: "About the Platform",
            blocks: [
              `${b} provides an online platform through which users can discover and register for events including hackathons, ideathons, webinars, expert AMAs, workshops and other community or learning activities.`,
              `${b} is operated by ${LEGAL_OPERATOR}.`,
            ],
          },
          {
            title: "Event Registration",
            blocks: [
              "When registering for an event, you agree to provide accurate and complete information.",
              "You are responsible for ensuring that the information provided during registration is correct.",
              "Certain events may have eligibility criteria, capacity limits, age requirements or other participation conditions. These requirements will be communicated on the relevant event page where applicable.",
            ],
          },
          {
            title: "Event Information",
            blocks: [
              "Event dates, timings, speakers, venues, formats, eligibility requirements and other details may be subject to change.",
              "We may update event information when necessary and will make reasonable efforts to communicate material changes to registered participants.",
            ],
          },
          {
            title: "Paid Events",
            blocks: [
              "Certain events may require payment of a registration or participation fee.",
              "The applicable fee will be displayed before completing the registration/payment process.",
              "Payment confirmation does not necessarily guarantee eligibility where an event has separate eligibility requirements.",
            ],
          },
          {
            title: "User Responsibilities",
            blocks: [
              "Users agree not to:",
              [
                "Provide false or misleading information",
                "Use the platform for unlawful purposes",
                "Attempt to interfere with or compromise the platform",
                "Misuse event registration systems",
                "Engage in abusive, threatening or disruptive behaviour",
                "Attempt to gain unauthorised access to accounts or systems",
                "Use the platform to distribute malicious content",
              ],
            ],
          },
          {
            title: "Event Participation",
            blocks: [
              "Participants are expected to comply with applicable event rules and reasonable instructions from event organisers.",
              "An organiser may restrict or remove participation where a participant violates applicable event rules, creates a safety or security concern, or engages in disruptive or prohibited conduct.",
            ],
          },
          {
            title: "Intellectual Property",
            blocks: [
              `Unless otherwise stated, content available on the ${b} platform, including its branding, website content, graphics, text and platform materials, is owned by or licensed to the platform operator.`,
              "Event-specific content may belong to the respective event organisers, speakers or other rights holders.",
              "You may not reproduce or commercially exploit platform content without appropriate permission.",
            ],
          },
          {
            title: "Third-Party Services",
            blocks: [
              "The platform may use third-party services for payment processing, communications, hosting, analytics or other functionality.",
              "Use of those services may be subject to the relevant third party's terms and policies.",
            ],
          },
          {
            title: "Payments and Refunds",
            blocks: [
              "Payments are subject to the applicable payment and refund terms displayed for the relevant event and our [Refund & Cancellation Policy](/refund-policy).",
            ],
          },
          {
            title: "Platform Availability",
            blocks: [
              "We aim to keep the platform available and functional but do not guarantee uninterrupted or error-free availability.",
              "Maintenance, technical problems, security incidents or circumstances outside our reasonable control may temporarily affect availability.",
            ],
          },
          {
            title: "Changes to Events",
            blocks: [
              `${b} or an event organiser may modify, postpone or cancel an event where reasonably necessary.`,
              "Where a material change occurs, reasonable efforts will be made to communicate the change to affected participants.",
            ],
          },
          {
            title: "Limitation",
            blocks: [
              `To the extent permitted by applicable law, ${b} and the platform operator will not be responsible for losses arising solely from circumstances beyond reasonable control, including technical failures, third-party service interruptions, network failures or event changes caused by external circumstances.`,
              "Nothing in these Terms excludes rights or liabilities that cannot legally be excluded.",
            ],
          },
          {
            title: "Privacy",
            blocks: [
              "Information collected through the platform is handled in accordance with our [Privacy Policy](/privacy-policy).",
            ],
          },
          {
            title: "Changes to These Terms",
            blocks: [
              "We may update these Terms & Conditions from time to time. Updated terms will be published on this page.",
            ],
          },
        ],
      };

    case "privacy-policy":
      return {
        slug,
        label: "Privacy Policy",
        title: "Privacy Policy",
        summary: `How ${b} collects, uses and protects your information.`,
        lastUpdated: UPDATED,
        sections: [
          {
            blocks: [
              `${b} ("${b}", "we", "us" or "our") respects your privacy and is committed to protecting the information you provide while using our website and participating in our events.`,
              `This Privacy Policy explains what information we collect, how we use it and the choices available to you when you use ${siteLink}.`,
            ],
          },
          {
            title: "Information We Collect",
            blocks: [
              "Depending on how you use the platform, we may collect information such as:",
              [
                "Name",
                "Email address",
                "Phone number",
                "Organisation, college or professional information",
                "Event registration information",
                "Payment and transaction information",
                "Information submitted through forms",
                "Communication and support requests",
                "Information relating to your participation in an event",
              ],
              "We may also automatically collect limited technical information such as browser type, device information, IP address and website usage information for security, analytics and service improvement.",
            ],
          },
          {
            title: "Payment Information",
            blocks: [
              "Payments for paid events may be processed through third-party payment service providers.",
              `${b} does not intend to store complete card, UPI or banking credentials on its own systems. Payment information may be processed directly by the applicable payment service provider in accordance with its privacy and security practices.`,
            ],
          },
          {
            title: "How We Use Information",
            blocks: [
              "We may use collected information to:",
              [
                "Register you for events",
                "Process and confirm payments",
                "Provide event-related communications",
                "Send joining instructions and updates",
                "Respond to customer-support requests",
                "Process refunds where applicable",
                "Maintain platform security",
                "Prevent fraudulent or unauthorised activity",
                "Improve our events and platform",
                "Meet applicable legal and regulatory requirements",
              ],
            ],
          },
          {
            title: "Event Communications",
            blocks: [
              "When you register for an event, we may send communications necessary to administer that event, including registration confirmations, payment confirmations, schedule changes, access instructions and other important event information.",
            ],
          },
          {
            title: "Sharing of Information",
            blocks: [
              "We may share relevant information with service providers who help us operate the platform, process payments, communicate with participants, provide event services or maintain our technology infrastructure.",
              "We may also disclose information where required by applicable law, regulation, legal process or governmental authority.",
              "We do not intend to sell personal information to third parties.",
            ],
          },
          {
            title: "Data Security",
            blocks: [
              "We use reasonable technical and organisational measures designed to protect information against unauthorised access, alteration, disclosure or destruction.",
              "However, no internet-based service can guarantee absolute security.",
            ],
          },
          {
            title: "Third-Party Services",
            blocks: [
              "Our platform may use third-party services for functions such as payment processing, analytics, communications, hosting and other infrastructure.",
              "Your use of such services may also be subject to the privacy policies of those providers.",
            ],
          },
          {
            title: "Cookies",
            blocks: [
              "The website may use cookies or similar technologies to maintain functionality, understand website usage and improve the user experience.",
              "You may be able to control cookies through your browser settings.",
            ],
          },
          {
            title: "Data Retention",
            blocks: [
              "We retain information for as long as reasonably necessary for the purposes described in this policy, including providing services, maintaining records, resolving disputes and complying with applicable legal obligations.",
            ],
          },
          {
            title: "Your Rights",
            blocks: [
              "Subject to applicable law, you may request access to, correction of or deletion of certain personal information held by us.",
              `To make a privacy-related request, contact us using the details provided on our ${CONTACT} page.`,
            ],
          },
          {
            title: "Children's Privacy",
            blocks: [
              "Our events may have specific age or eligibility requirements. Where an event is intended for a particular age group, the applicable event-specific requirements will apply.",
              "We do not knowingly collect personal information from children in circumstances where collection is prohibited by applicable law.",
            ],
          },
          {
            title: "Changes to This Policy",
            blocks: [
              'We may update this Privacy Policy from time to time. The updated version will be published on this page with the revised "Last Updated" date.',
            ],
          },
        ],
      };

    case "refund-policy":
      return {
        slug,
        label: "Refund Policy",
        title: "Refund & Cancellation Policy",
        summary: `Refund and cancellation terms for registrations and payments made through ${b}.`,
        lastUpdated: UPDATED,
        sections: [
          {
            blocks: [
              `This Refund & Cancellation Policy applies to registrations and payments made through ${b}.`,
              "Because events may have different organisers, formats and participation requirements, the refund terms applicable to a particular event may also be specified on its event page.",
            ],
          },
          {
            title: `Event Cancellation by ${b} or Organiser`,
            blocks: [
              `If an event is cancelled by ${b} or the applicable event organiser, registered participants may be eligible for a refund of the event registration fee.`,
              "Where applicable, the refund will be processed to the original payment method used for the transaction.",
            ],
          },
          {
            title: "Event Rescheduling",
            blocks: [
              "If an event is rescheduled, the registration may remain valid for the rescheduled event.",
              "Where a refund option is offered because of the rescheduling, the applicable instructions and timeline will be communicated to registered participants.",
            ],
          },
          {
            title: "Participant Cancellation",
            blocks: [
              "Refund eligibility for participant-initiated cancellation depends on the specific event's cancellation terms.",
              "Where an event-specific refund deadline is provided on the event page, that deadline will apply.",
              `If no event-specific cancellation terms are provided, refund requests may be submitted through our ${CONTACT} page and will be reviewed based on the circumstances and applicable event terms.`,
            ],
          },
          {
            title: "Non-Refundable Registrations",
            blocks: [
              "Certain event registrations, tickets, workshops or services may be explicitly marked as non-refundable before payment.",
              "Where a registration is identified as non-refundable, the participant will not ordinarily be eligible for a refund except where required by applicable law or where the event is cancelled or otherwise qualifies for a refund under the applicable terms.",
            ],
          },
          {
            title: "Duplicate or Erroneous Payments",
            blocks: [
              "If you believe you have made a duplicate payment or were charged incorrectly, please contact us with:",
              [
                "Name",
                "Registered email address",
                "Event name",
                "Transaction/order ID",
                "Date of transaction",
                "Relevant payment details or evidence",
              ],
              "We will investigate the transaction and take appropriate action.",
            ],
          },
          {
            title: "Refund Processing",
            blocks: [
              "Once a refund is approved, the refund will generally be initiated to the original payment method.",
              "The time taken for the amount to appear in your account may depend on the payment gateway, bank or payment method used.",
            ],
          },
          {
            title: "How to Request a Refund",
            blocks: [
              "Send your refund request to:",
              [`Email: [${LEGAL_EMAIL}](mailto:${LEGAL_EMAIL})`],
              "Please include the event name and transaction/order ID.",
            ],
          },
          {
            title: "Event-Specific Terms",
            blocks: [
              "Where an event page contains specific cancellation, refund or ticketing conditions, those conditions will apply to the relevant event.",
            ],
          },
        ],
      };
  }
}

/** Anchor id for a numbered section. */
export const sectionId = (n: number) => `section-${n}`;

/** Whole minutes to read the document, at about 220 words a minute. */
export function readingMinutes(doc: LegalDoc): number {
  const words = doc.sections
    .flatMap((s) => [s.title ?? "", ...s.blocks.flat()])
    .join(" ")
    .split(/\s+/).length;
  return Math.max(1, Math.round(words / 220));
}
