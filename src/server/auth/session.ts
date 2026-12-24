// Moved to the shared package; this path stays so existing imports keep working.
// Signing (startSession, signSession) is for guest OTP sign-in only; Landing
// issues every other session.
export * from "@globalcommunityofdomainexpert/session";
export { signSession, startSession } from "@globalcommunityofdomainexpert/session/sign";
