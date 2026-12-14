import "server-only";
import { getBlobStore as storeFor, type BlobStore, type Env } from "@globalcommunityofdomainexpert/storage";

// Storage itself (BlobStore, the s3 driver, STORAGE_* settings) lives in the
// shared storage package. What stays here is which buckets Events uses.
export {
  keyAfterPrefix,
  ociObjectUrlPrefix,
  readAll,
  requiredEnv,
  toWebStream,
  type BlobObject,
  type BlobStore,
  type Env,
  type MultipartPart,
  type PutOptions,
} from "@globalcommunityofdomainexpert/storage";

// The buckets the app uses. Each name comes from STORAGE_<X>_BUCKET, or the
// older OCI_* variable.
export type Bucket = "audio" | "media" | "events" | "recordings";

const BUCKET_ENV: Record<Bucket, { names: string[]; fallback?: string }> = {
  // Participants' audio submissions. Public read.
  audio: { names: ["STORAGE_AUDIO_BUCKET", "OCI_BUCKET_NAME"] },
  // Gallery photos and partner logos. Public read.
  media: { names: ["STORAGE_MEDIA_BUCKET", "OCI_MEDIA_BUCKET_NAME"] },
  // Event cover and card images. Public read.
  events: {
    names: ["STORAGE_EVENTS_BUCKET", "OCI_EVENTS_BUCKET_NAME"],
    fallback: "events",
  },
  // Live-room recordings. PRIVATE: served only through the replay route.
  recordings: {
    names: ["STORAGE_RECORDINGS_BUCKET", "OCI_RECORDINGS_BUCKET_NAME"],
  },
};

export function bucketName(bucket: Bucket, env: Env = process.env): string {
  const { names, fallback } = BUCKET_ENV[bucket];
  for (const name of names) if (env[name]) return env[name];
  if (fallback) return fallback;
  throw new Error(`Missing required env var: ${names.join(" or ")}`);
}

export function getBlobStore(bucket: Bucket): Promise<BlobStore> {
  return storeFor(bucketName(bucket));
}
