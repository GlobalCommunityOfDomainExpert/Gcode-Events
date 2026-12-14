// Moved to the shared package; this path stays so existing imports keep working.
// MAIL_DRIVER picks the transport (apex | smtp); see the package README.
export { getMailer, type EmailMessage, type Mailer } from "@globalcommunityofdomainexpert/email";
