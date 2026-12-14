import "server-only";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import { getBlobStore, readAll } from "./blob-store";

// What the app stores: audio submissions, organizer images, event cover and
// card images, live-room recordings. Talks to a BlobStore only (see
// blob-store.ts), so it doesn't care which provider holds the bytes.
// Server-only. Never import this from a client component.

// Guards the audio-proxy route against becoming an open proxy — audio
// submissions can also be arbitrary external links (Google Drive/YouTube,
// via the "link" submission mode), so anything that isn't our own bucket
// must be rejected before it's ever fetched server-side.
export async function isOwnAudioObjectUrl(url: string): Promise<boolean> {
  return (await getBlobStore("audio")).keyFromUrl(url) !== null;
}

// True only for an object in our own media bucket, so a stored screenshot
// link can't point anywhere else.
export async function isOwnMediaObjectUrl(url: string): Promise<boolean> {
  return (await getBlobStore("media")).keyFromUrl(url) !== null;
}

// Recording container varies by browser: Chrome/Android/desktop Safari give
// WebM/Opus, iOS Safari's MediaRecorder only supports MP4/AAC. Naming every
// object ".webm" regardless of actual bytes made iOS-recorded audio
// undownloadable as audio on iPhone (extension/Content-Type conflict trips
// AVFoundation's strict demuxer selection, even though the bytes are valid).
function audioExtension(contentType: string): string {
  if (contentType.includes("mp4") || contentType.includes("m4a")) return "m4a";
  if (contentType.includes("ogg")) return "ogg";
  return "webm";
}

// Apple devices (Safari file picker, iOS Voice Memos exports) commonly
// report a .m4a file's own MIME type as "audio/x-m4a" rather than the
// standard "audio/mp4"/"audio/aac". That non-standard type gets stored as
// this object's Content-Type and served back verbatim — most browsers'
// inline <audio> player won't recognize it as playable even though the
// underlying AAC-in-MP4 bytes are completely valid (Safari, which invented
// the type, plays it fine — nothing else does). Normalize before storing.
export function normalizeAudioContentType(contentType: string): string {
  return contentType === "audio/x-m4a" ? "audio/mp4" : contentType;
}

// Same object path per participant on every call — a re-record overwrites
// the previous upload instead of accumulating orphaned objects.
function audioObjectName(participantId: string, contentType: string): string {
  return `participants/${participantId}/audio.${audioExtension(contentType)}`;
}

// Safari's audio-only MediaRecorder writes MP4/AAC with a bogus `mvhd`
// duration (observed: a few seconds of real audio reported as ~40 minutes
// by every player, since HTMLMediaElement trusts that header field). Remux
// with `-c copy` — no re-encode, just has ffmpeg recompute and rewrite a
// correct moov/mvhd duration from the actual sample count. Runs for every
// container, not just mp4: cheap, and a no-op if the source was already fine.
async function remuxAudio(input: Buffer, extension: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "audio-remux-"));
  const inPath = join(dir, `in.${extension}`);
  const outPath = join(dir, `out.${extension}`);
  try {
    await writeFile(inPath, input);
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(ffmpeg.path, [
        "-y",
        "-i",
        inPath,
        "-c",
        "copy",
        ...(extension === "m4a" ? ["-movflags", "+faststart"] : []),
        outPath,
      ]);
      let stderr = "";
      proc.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      proc.on("error", reject);
      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg remux exited ${code}: ${stderr}`));
      });
    });
    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Uploaded server-side: the browser can't PUT to the bucket directly without
// a CORS rule on it, so the blob is proxied through here instead of using a
// pre-signed URL.
export async function uploadAudioObject(
  participantId: string,
  body: Buffer,
  rawContentType: string,
): Promise<string> {
  const contentType = normalizeAudioContentType(rawContentType);
  const store = await getBlobStore("audio");
  const key = audioObjectName(participantId, contentType);

  let putBody = body;
  try {
    putBody = await remuxAudio(body, audioExtension(contentType));
  } catch (err) {
    console.error("[uploadAudioObject] remux failed, storing original", err);
  }

  await store.put(key, putBody, { contentType });

  // Plain object URL, not a signed one — only resolves for a reviewer if the
  // bucket is public (read-only). Same "anyone with the link" trust model as
  // the old Drive-link flow, just backed by the bucket setting instead.
  return store.publicUrl(key);
}

// Organizer images (gallery photos, partner logos), in the media bucket.
// Random object names, so nothing is overwritten or guessable; same
// public-bucket URL model as audio.
export async function uploadImageObject(
  folder: string,
  extension: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const store = await getBlobStore("media");
  const key = `${folder}/${randomUUID()}.${extension}`;
  await store.put(key, body, {
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
  });
  return store.publicUrl(key);
}

// Event cover and card images live in the events bucket at
// "<eventId>/cover.<ext>" and "<eventId>/card.<ext>". The name is reused on
// every upload, so the object can't be cached as immutable: the returned URL
// carries ?v=<time> to bust caches instead.
export type EventImageKind = "cover" | "card";

function eventImageObjectName(
  eventId: number,
  kind: EventImageKind,
  extension: string,
): string {
  return `${eventId}/${kind}.${extension}`;
}

export async function uploadEventImage(
  eventId: number,
  kind: EventImageKind,
  extension: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const store = await getBlobStore("events");
  const key = eventImageObjectName(eventId, kind, extension);
  await store.put(key, body, {
    contentType,
    cacheControl: "public, max-age=300, stale-while-revalidate=86400",
  });
  return `${store.publicUrl(key)}?v=${Date.now()}`;
}

// The extension of a stored event image URL ("<id>/<kind>.<ext>" in the events
// bucket), or null when the URL points anywhere else (legacy or external).
export async function eventImageExtension(
  url: string | null,
  eventId: number,
  kind: EventImageKind,
): Promise<string | null> {
  if (!url) return null;
  const key = (await getBlobStore("events")).keyFromUrl(url);
  const match = key?.match(/^(\d+)\/(cover|card)\.([a-z0-9]+)$/);
  if (!match || Number(match[1]) !== eventId || match[2] !== kind) return null;
  return match[3];
}

// Best effort: a missing object is fine.
export async function deleteEventImage(
  eventId: number,
  kind: EventImageKind,
  extension: string,
): Promise<void> {
  const store = await getBlobStore("events");
  await store.delete(eventImageObjectName(eventId, kind, extension));
}

// Large uploads (bigger than Vercel's serverless function body cap, ~4.5MB)
// go through a multipart upload instead of a single put — same server-proxy
// trust model, just split into parts so no single request body crosses the
// Lambda payload limit.
export async function startAudioMultipartUpload(
  participantId: string,
  rawContentType: string,
): Promise<string> {
  const contentType = normalizeAudioContentType(rawContentType);
  const store = await getBlobStore("audio");
  return store.multipart.start(
    audioObjectName(participantId, contentType),
    contentType,
  );
}

export async function uploadAudioPart(
  participantId: string,
  uploadId: string,
  partNum: number,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const store = await getBlobStore("audio");
  return store.multipart.uploadPart(
    audioObjectName(participantId, normalizeAudioContentType(contentType)),
    uploadId,
    partNum,
    body,
  );
}

export async function commitAudioMultipartUpload(
  participantId: string,
  uploadId: string,
  parts: { partNum: number; etag: string }[],
  rawContentType: string,
): Promise<string> {
  const contentType = normalizeAudioContentType(rawContentType);
  const store = await getBlobStore("audio");
  const key = audioObjectName(participantId, contentType);

  await store.multipart.commit(key, uploadId, parts);

  // Multipart-assembled objects skip uploadAudioObject's remux (parts are
  // uploaded individually, before the full file exists) — fetch the just-
  // committed object back and remux it in place so the same bogus-duration
  // fix applies here too.
  try {
    const original = await readAll((await store.get(key)).body);
    const remuxed = await remuxAudio(original, audioExtension(contentType));
    await store.put(key, remuxed, { contentType });
  } catch (err) {
    console.error(
      "[commitAudioMultipartUpload] remux failed, keeping original",
      err,
    );
  }

  return store.publicUrl(key);
}

export async function abortAudioMultipartUpload(
  participantId: string,
  uploadId: string,
  contentType: string,
): Promise<void> {
  const store = await getBlobStore("audio");
  await store.multipart.abort(
    audioObjectName(participantId, normalizeAudioContentType(contentType)),
    uploadId,
  );
}

// Live-room recordings live in their own PRIVATE bucket: no public URL
// exists, so a recording is reachable only through the ticket-checked replay
// route, which streams it from here.

/** Stores a recording and returns its object name (not a URL). */
export async function uploadRecordingObject(
  eventId: number,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const store = await getBlobStore("recordings");
  const key = `events/${eventId}/recording-${randomUUID()}`;
  await store.put(key, body, { contentType });
  return key;
}

/** A recording as a web stream, honouring a Range header so players can seek. */
export async function getRecordingObject(
  objectName: string,
  range?: string | null,
): Promise<{
  body: ReadableStream;
  contentType: string;
  contentLength?: string;
  contentRange?: string;
  status: 200 | 206;
}> {
  const store = await getBlobStore("recordings");
  // Only a plain "bytes=start-end" is passed on; anything else gets the
  // whole object.
  const validRange =
    range && /^bytes=(\d+-\d*|\d*-\d+)$/.test(range) ? range : undefined;
  const object = await store.get(objectName, validRange);
  return {
    body: object.body,
    contentType: object.contentType ?? "video/mp4",
    contentLength:
      object.contentLength !== undefined
        ? String(object.contentLength)
        : undefined,
    contentRange: object.contentRange,
    status: validRange && object.contentRange ? 206 : 200,
  };
}
