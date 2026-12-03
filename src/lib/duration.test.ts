import { describe, expect, it } from "vitest";
import { endFromDuration, parseDurationMs } from "./duration";

describe("parseDurationMs", () => {
  it("reads the common spellings", () => {
    expect(parseDurationMs("3 hours")).toBe(3 * 3_600_000);
    expect(parseDurationMs("1h 30m")).toBe(90 * 60_000);
    expect(parseDurationMs("1.5 hrs")).toBe(90 * 60_000);
    expect(parseDurationMs("90 min")).toBe(90 * 60_000);
    expect(parseDurationMs("2 days")).toBe(2 * 86_400_000);
  });
  it("ignores text without a number and unit", () => {
    expect(parseDurationMs("")).toBeNull();
    expect(parseDurationMs("all evening")).toBeNull();
    expect(parseDurationMs("3 months")).toBeNull();
  });
  it("adds the duration to the start", () => {
    expect(endFromDuration("2026-12-05T11:00:00+05:30", "2 hours")).toBe(
      "2026-12-05T07:30:00.000Z",
    );
    expect(endFromDuration(null, "2 hours")).toBeUndefined();
  });
});
