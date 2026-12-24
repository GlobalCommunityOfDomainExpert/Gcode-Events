import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BlobStore, Bucket } from "./blob-store";

// ffmpeg is not run in tests: remux fails and the original bytes are kept.
vi.mock("@ffmpeg-installer/ffmpeg", () => ({
  default: { path: "/nonexistent/ffmpeg" },
}));

type Stored = { body: Buffer; contentType: string; cacheControl?: string };

// In-memory BlobStore, one per bucket. URLs: https://blob/<bucket>/<key>.
function memoryStore(bucket: string) {
  const objects = new Map<string, Stored>();
  const uploads = new Map<string, { key: string; parts: Map<number, Buffer>; contentType: string }>();
  const base = `https://blob/${bucket}/`;
  const store: BlobStore = {
    async put(key, body, { contentType, cacheControl }) {
      objects.set(key, { body, contentType, cacheControl });
    },
    async get(key, range) {
      const o = objects.get(key);
      if (!o) throw new Error(`no ${key}`);
      let bytes = o.body;
      let contentRange: string | undefined;
      const m = range?.match(/^bytes=(\d+)-(\d*)$/);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : o.body.length - 1;
        bytes = o.body.subarray(start, end + 1);
        contentRange = `bytes ${start}-${end}/${o.body.length}`;
      }
      return {
        body: new Blob([new Uint8Array(bytes)]).stream(),
        contentType: o.contentType,
        contentLength: bytes.length,
        contentRange,
      };
    },
    async delete(key) {
      objects.delete(key);
    },
    publicUrl: (key) => base + key,
    keyFromUrl: (url) =>
      url.startsWith(base) ? url.slice(base.length).split("?")[0] : null,
    multipart: {
      async start(key, contentType) {
        const id = `up-${uploads.size + 1}`;
        uploads.set(id, { key, parts: new Map(), contentType });
        return id;
      },
      async uploadPart(key, uploadId, partNum, body) {
        const u = uploads.get(uploadId)!;
        expect(u.key).toBe(key);
        u.parts.set(partNum, body);
        return `etag-${partNum}`;
      },
      async commit(key, uploadId, parts) {
        const u = uploads.get(uploadId)!;
        const body = Buffer.concat(
          [...parts].sort((a, b) => a.partNum - b.partNum).map((p) => u.parts.get(p.partNum)!),
        );
        objects.set(key, { body, contentType: u.contentType });
        uploads.delete(uploadId);
      },
      async abort(_key, uploadId) {
        uploads.delete(uploadId);
      },
    },
  };
  return { store, objects, uploads };
}

const stores = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./blob-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./blob-store")>()),
  getBlobStore: async (bucket: Bucket) =>
    (stores.get(bucket) as { store: BlobStore }).store,
}));

const media = await import("./media");

type Mem = ReturnType<typeof memoryStore>;
const mem = (bucket: Bucket) => stores.get(bucket) as Mem;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const b of ["audio", "media", "events", "recordings"] as const) {
    stores.set(b, memoryStore(b));
  }
});

describe("audio", () => {
  it("stores one object per participant with a normalized type", async () => {
    const url = await media.uploadAudioObject("7", Buffer.from("abc"), "audio/x-m4a");
    expect(url).toBe("https://blob/audio/participants/7/audio.m4a");
    expect(mem("audio").objects.get("participants/7/audio.m4a")).toMatchObject({
      contentType: "audio/mp4",
    });
    expect(await media.isOwnAudioObjectUrl(url)).toBe(true);
    expect(await media.isOwnAudioObjectUrl("https://drive.google.com/x")).toBe(false);
  });

  it("assembles a multipart upload in part order", async () => {
    const id = await media.startAudioMultipartUpload("9", "audio/webm");
    const e2 = await media.uploadAudioPart("9", id, 2, Buffer.from("world"), "audio/webm");
    const e1 = await media.uploadAudioPart("9", id, 1, Buffer.from("hello "), "audio/webm");
    const url = await media.commitAudioMultipartUpload(
      "9",
      id,
      [
        { partNum: 2, etag: e2 },
        { partNum: 1, etag: e1 },
      ],
      "audio/webm",
    );
    expect(url).toBe("https://blob/audio/participants/9/audio.webm");
    expect(
      mem("audio").objects.get("participants/9/audio.webm")?.body.toString(),
    ).toBe("hello world");
  });

  it("aborts a multipart upload", async () => {
    const id = await media.startAudioMultipartUpload("9", "audio/ogg");
    await media.abortAudioMultipartUpload("9", id, "audio/ogg");
    expect(mem("audio").uploads.size).toBe(0);
  });
});

describe("images", () => {
  it("puts organizer images under a random name, cached as immutable", async () => {
    const url = await media.uploadImageObject("gallery", "webp", Buffer.from("x"), "image/webp");
    expect(url).toMatch(/^https:\/\/blob\/media\/gallery\/[0-9a-f-]{36}\.webp$/);
    const [stored] = mem("media").objects.values();
    expect(stored.cacheControl).toBe("public, max-age=31536000, immutable");
  });

  it("overwrites event images by name and busts caches with ?v=", async () => {
    const url = await media.uploadEventImage(5, "cover", "png", Buffer.from("x"), "image/png");
    expect(url).toMatch(/^https:\/\/blob\/events\/5\/cover\.png\?v=\d+$/);
    expect(await media.eventImageExtension(url, 5, "cover")).toBe("png");
    expect(await media.eventImageExtension(url, 5, "card")).toBeNull();
    expect(await media.eventImageExtension(url, 6, "cover")).toBeNull();
    expect(await media.eventImageExtension("https://elsewhere/5/cover.png", 5, "cover")).toBeNull();
    expect(await media.eventImageExtension(null, 5, "cover")).toBeNull();

    await media.deleteEventImage(5, "cover", "png");
    expect(mem("events").objects.size).toBe(0);
  });
});

describe("recordings", () => {
  it("returns the key, not a URL, and serves ranges", async () => {
    const key = await media.uploadRecordingObject(3, Buffer.from("0123456789"), "video/webm");
    expect(key).toMatch(/^events\/3\/recording-[0-9a-f-]{36}$/);

    const whole = await media.getRecordingObject(key, null);
    expect(whole).toMatchObject({ status: 200, contentType: "video/webm", contentLength: "10" });

    const part = await media.getRecordingObject(key, "bytes=2-4");
    expect(part).toMatchObject({ status: 206, contentRange: "bytes 2-4/10", contentLength: "3" });
    expect(await new Response(part.body).text()).toBe("234");
  });

  it("ignores a malformed Range", async () => {
    const key = await media.uploadRecordingObject(3, Buffer.from("abc"), "video/mp4");
    const res = await media.getRecordingObject(key, "bytes=a-b");
    expect(res.status).toBe(200);
  });
});
