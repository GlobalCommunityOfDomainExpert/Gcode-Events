import { describe, expect, it } from "vitest";
import { estimateVideoCost } from "./video-cost";

const base = { minutes: 60, stage: 2, attendees: 100, recording: false };

describe("estimateVideoCost", () => {
  it("prices a webinar: stage, encoding and viewers", () => {
    const { totalUsd } = estimateVideoCost({ ...base, audience: "livestream" });
    expect(totalUsd).toBeCloseTo(0.48 + 2.4 + 6);
  });
  it("prices an interactive call per person, plus recording", () => {
    const { totalUsd } = estimateVideoCost({
      ...base,
      audience: "interactive",
      attendees: 48,
      recording: true,
    });
    expect(totalUsd).toBeCloseTo(50 * 60 * 0.004 + 0.9);
  });
});
