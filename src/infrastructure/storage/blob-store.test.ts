import { describe, expect, it } from "vitest";
import { bucketName, keyAfterPrefix, ociObjectUrlPrefix } from "./blob-store";

describe("bucketName", () => {
  it("prefers STORAGE_* over the older OCI_* names", () => {
    const env = { OCI_BUCKET_NAME: "old", STORAGE_AUDIO_BUCKET: "new" };
    expect(bucketName("audio", env)).toBe("new");
    expect(bucketName("audio", { OCI_BUCKET_NAME: "old" })).toBe("old");
  });

  it("defaults the events bucket and requires the others", () => {
    expect(bucketName("events", {})).toBe("events");
    expect(() => bucketName("recordings", {})).toThrow(
      "Missing required env var: STORAGE_RECORDINGS_BUCKET or OCI_RECORDINGS_BUCKET_NAME",
    );
  });
});

describe("keyAfterPrefix", () => {
  const prefix = ociObjectUrlPrefix("ap-mumbai-1", "ns", "events");

  it("decodes the key and drops the query", () => {
    expect(keyAfterPrefix(`${prefix}12%2Fcover.png?v=1`, prefix)).toBe("12/cover.png");
  });

  it("rejects other URLs and empty keys", () => {
    expect(keyAfterPrefix("https://evil.example/x", prefix)).toBeNull();
    expect(keyAfterPrefix(prefix, prefix)).toBeNull();
    expect(keyAfterPrefix(`${prefix}%E0%A4`, prefix)).toBeNull();
  });
});
