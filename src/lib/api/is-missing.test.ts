import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { isMissing } from "./is-missing";

describe("isMissing", () => {
  it("is true only when the server says there's no such thing", () => {
    expect(isMissing(new ApiError("Event not found", 404))).toBe(true);
    expect(isMissing(new ApiError("Invalid request", 400))).toBe(true);
    expect(isMissing(new ApiError("Something went wrong", 500))).toBe(false);
    expect(isMissing(new ApiError("Request failed: 504", 504))).toBe(false);
    expect(isMissing(new TypeError("Failed to fetch"))).toBe(false);
  });
});
