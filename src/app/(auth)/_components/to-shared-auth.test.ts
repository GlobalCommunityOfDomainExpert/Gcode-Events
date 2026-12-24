import { describe, expect, it } from "vitest";
import { sharedAuthHref } from "./to-shared-auth";

const q = (s: string) => new URLSearchParams(s);

describe("sharedAuthHref", () => {
  it("sends sign-in back to the Events page it came from", () => {
    expect(sharedAuthHref("sign-in", q("redirect=/panelist-invites/24"))).toBe(
      "/sign-in?redirect=%2Fevents%2Fpanelist-invites%2F24",
    );
  });

  it("defaults the way back to Events home", () => {
    expect(sharedAuthHref("sign-up", q(""))).toBe("/sign-up?redirect=%2Fevents");
  });

  it("refuses an off-site redirect", () => {
    expect(sharedAuthHref("sign-in", q("redirect=//evil.example"))).toBe("/sign-in?redirect=%2Fevents");
    expect(sharedAuthHref("sign-in", q("redirect=https://evil.example"))).toBe("/sign-in?redirect=%2Fevents");
  });

  it("carries the reset token, and nothing else", () => {
    expect(sharedAuthHref("reset-password", q("token=abc&redirect=/x"))).toBe("/reset-password?token=abc");
    expect(sharedAuthHref("forgot-password", q("redirect=/x"))).toBe("/forgot-password");
  });
});
