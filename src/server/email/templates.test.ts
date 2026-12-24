import { expect, it } from "vitest";
import { otpEmail, passwordResetEmail } from "./account";
import { joinLinkEmail } from "./join-link";
import { roundDisplayName } from "./round-shortlist";

it("join link: IST date and time, the link escaped in the HTML", () => {
  const mail = joinLinkEmail({
    to: "g@x.com",
    fullName: null,
    eventTitle: "Webinar <1>",
    start: new Date("2026-12-01T13:30:00Z"),
    joinUrl: "https://events.gcode.in/events/5/live?t=a&b",
  });
  expect(mail.subject).toBe("Your link to join Webinar <1>");
  expect(mail.text).toBe(
    "Your link to join Webinar <1> (01 Dec 2026 19:00 IST): https://events.gcode.in/events/5/live?t=a&b . " +
      "The room opens 15 minutes before the start. This link is personal; please do not share it.",
  );
  expect(mail.html).toContain('href="https://events.gcode.in/events/5/live?t=a&amp;b"');
  expect(mail.html).toContain("Webinar &lt;1&gt;");
  expect(mail.html).toContain("Dear <strong>there</strong>");
});

it("join link without a start date says TBA", () => {
  const mail = joinLinkEmail({
    to: "g@x.com",
    fullName: "Gee",
    eventTitle: "W",
    start: null,
    joinUrl: "https://x",
  });
  expect(mail.text).toContain("(TBA )");
});

it("account mails keep the packages' subjects and text", () => {
  expect(otpEmail({ to: "a@x.com", fullName: "A", otp: "AB12CD" })).toMatchObject({
    subject: "Verify your GCODE Account",
    text: "Your GCODE verification code is: AB12CD. Valid for 15 minutes.",
  });
  expect(
    passwordResetEmail({ to: "a@x.com", fullName: "A", link: "https://r?token=1" }),
  ).toMatchObject({
    subject: "Reset your GCODE password",
    text: "Reset your GCODE password: https://r?token=1. Valid for 30 minutes.",
  });
});

it("round names drop their 'Round N:' prefix", () => {
  expect(roundDisplayName("Round 2: Finals")).toBe("Finals");
  expect(roundDisplayName("round 10 :  Semi")).toBe("Semi");
  expect(roundDisplayName("Auditions")).toBe("Auditions");
});
