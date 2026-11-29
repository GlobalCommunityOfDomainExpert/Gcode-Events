import { describe, expect, it } from "vitest";
import { resolveImageUrl } from "./format";

describe("resolveImageUrl", () => {
  it("prefixes the legacy ORDS cover and card paths with the base path", () => {
    expect(resolveImageUrl("/events/481/cover-image-file")).toBe("/events/api/v1/events/481/cover-image");
    expect(resolveImageUrl("/events/481/card-image-file")).toBe("/events/api/v1/events/481/card-image");
  });

  it("prefixes bare same-origin paths", () => {
    expect(resolveImageUrl("/api/v1/events/481/cover-image")).toBe("/events/api/v1/events/481/cover-image");
    expect(resolveImageUrl("/images/a.png")).toBe("/events/images/a.png");
  });

  it("leaves already-prefixed, absolute and local URLs alone", () => {
    expect(resolveImageUrl("/events/api/v1/events/481/cover-image")).toBe("/events/api/v1/events/481/cover-image");
    expect(resolveImageUrl("https://objectstorage.example/x.png")).toBe("https://objectstorage.example/x.png");
    expect(resolveImageUrl("blob:abc")).toBe("blob:abc");
  });

  it("returns undefined for empty or unknown paths", () => {
    expect(resolveImageUrl(null)).toBeUndefined();
    expect(resolveImageUrl("/something-else")).toBeUndefined();
  });
});
