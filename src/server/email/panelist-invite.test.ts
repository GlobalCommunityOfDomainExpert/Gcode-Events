import { afterEach, expect, it, vi } from "vitest";

const { panelistInviteEmail } = await import("./panelist-invite");

afterEach(() => {
  vi.unstubAllEnvs();
});

const base = { to: "jo@x.com", panelistId: 42, eventTitle: "Hack Night" };

it("matches the package's judge invite", () => {
  vi.stubEnv("PUBLIC_BASE_URL", undefined);
  const mail = panelistInviteEmail({ ...base, role: "JUDGE" });
  expect(mail.to).toBe("jo@x.com");
  expect(mail.subject).toBe("You're invited to judge Hack Night");
  expect(mail.text).toBe(
    "You've been invited to judge Hack Night. Respond: https://events.gcode.in/events/panelist-invites/42",
  );
  expect(mail.html).toContain("join as a judging panelist for");
  expect(mail.html).toContain("You&rsquo;re Invited to Judge<br/>");
  expect(mail.html).toContain(
    'href="https://events.gcode.in/events/panelist-invites/42"',
  );
  expect(mail.html).toContain("Reference: Hack Night");
});

it("words mentor and speaker invites by role", () => {
  expect(panelistInviteEmail({ ...base, role: "MENTOR" }).subject).toBe(
    "You're invited to mentor at Hack Night",
  );
  const speaker = panelistInviteEmail({ ...base, role: "SPEAKER" });
  expect(speaker.subject).toBe("You're invited to speak at Hack Night");
  expect(speaker.html).toContain("join as a speaker for");
  expect(speaker.html).toContain("Invited to Speak at<br/>");
});

it("escapes the event title in the HTML but not in the text", () => {
  const mail = panelistInviteEmail({
    ...base,
    eventTitle: "R&D <Summit>",
    role: "JUDGE",
  });
  expect(mail.html).toContain("R&amp;D &lt;Summit&gt;");
  expect(mail.html).not.toContain("<Summit>");
  expect(mail.text).toContain("R&D <Summit>");
});

it("links to PUBLIC_BASE_URL when it is set", () => {
  vi.stubEnv("PUBLIC_BASE_URL", "https://uat.gcode.in/events/");
  expect(panelistInviteEmail({ ...base, role: "JUDGE" }).text).toContain(
    "https://uat.gcode.in/events/panelist-invites/42",
  );
});
