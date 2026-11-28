import { type EnvSource } from "../../utils/env.ts";
import { getPlatformBinding } from "../../platform/runtime.ts";
import { ServiceConfigurationError } from "../service-config.ts";
import {
  normalizeStorageKey,
  type StorageObjectHead,
  StorageObjectNotFoundError,
  type StorageService,
} from "./types.ts";

// Cloudflare R2 storage, through the bucket binding a Worker is given. The
// bucket is private: nothing in it has a public URL, and every read goes
// through the app, which checks who is asking first.

/** The binding name of the bucket in wrangler.jsonc, unless R2_BUCKET_BINDING names another. */
export const DEFAULT_R2_BUCKET_BINDING = "SIGNUDOC_FILES";

// Only the parts of the R2 binding this driver uses, so the app does not
// need @cloudflare/workers-types. See
// https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
type R2ObjectLike = {
  etag: string;
  httpMetadata?: { contentType?: string };
  size: number;
};

type R2ObjectBodyLike = R2ObjectLike & {
  arrayBuffer(): Promise<ArrayBuffer>;
  body: ReadableStream<Uint8Array>;
};

export type R2BucketLike = {
  delete(key: string): Promise<void>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView,
    options?: {
      httpMetadata?: { contentType?: string };
      onlyIf?: Headers;
    },
  ): Promise<R2ObjectLike | null>;
};

export function r2BucketBindingName(env: EnvSource = process.env): string {
  return env.R2_BUCKET_BINDING?.trim() || DEFAULT_R2_BUCKET_BINDING;
}

/** True when the current Worker request has the files bucket bound. */
export function hasR2Binding(env: EnvSource = process.env): boolean {
  return getPlatformBinding(r2BucketBindingName(env)) !== undefined;
}

type CreateR2StorageServiceOptions = {
  /** The bucket to use. Defaults to the binding of the current request. */
  bucket?: R2BucketLike;
  env?: EnvSource;
};

export function createR2StorageService({
  bucket,
  env = process.env,
}: CreateR2StorageServiceOptions = {}): StorageService {
  const bindingName = r2BucketBindingName(env);

  // A binding belongs to the request that received it, so it is looked up
  // on each call rather than kept.
  function getBucket(): R2BucketLike {
    const resolved = bucket ?? getPlatformBinding<R2BucketLike>(bindingName);

    if (!resolved) {
      throw new ServiceConfigurationError("storage", [bindingName]);
    }

    return resolved;
  }

  async function headObject(key: string): Promise<StorageObjectHead> {
    const normalizedKey = normalizeStorageKey(key);
    const object = await getBucket().head(normalizedKey);

    if (!object) {
      return { bucketName: bindingName, exists: false, key: normalizedKey };
    }

    return {
      bucketName: bindingName,
      contentLength: object.size,
      contentType: object.httpMetadata?.contentType,
      etag: object.etag,
      exists: true,
      key: normalizedKey,
    };
  }

  async function fetchObject(key: string) {
    const normalizedKey = normalizeStorageKey(key);
    const object = await getBucket().get(normalizedKey);

    if (!object) {
      throw new StorageObjectNotFoundError(normalizedKey);
    }

    return { normalizedKey, object };
  }

  return {
    async deleteObject(key) {
      await getBucket().delete(normalizeStorageKey(key));
    },
    async getObject(key) {
      const { normalizedKey, object } = await fetchObject(key);
      const body = new Uint8Array(await object.arrayBuffer());

      return {
        body,
        bucketName: bindingName,
        contentLength: body.byteLength,
        contentType: object.httpMetadata?.contentType,
        etag: object.etag,
        key: normalizedKey,
      };
    },
    async getObjectStream(key) {
      const { normalizedKey, object } = await fetchObject(key);

      return {
        bucketName: bindingName,
        contentLength: object.size,
        contentType: object.httpMetadata?.contentType,
        key: normalizedKey,
        stream: object.body,
      };
    },
    headObject,
    async putObject(input) {
      const normalizedKey = normalizeStorageKey(input.key);

      // With keepExisting, R2 itself refuses the write when the key is
      // taken (If-None-Match: *), evaluated atomically as the write
      // commits, so of two writers exactly one is kept. put() then returns
      // null, which here means the object that is there stays.
      await getBucket().put(normalizedKey, input.body, {
        httpMetadata: { contentType: input.contentType },
        ...(input.keepExisting
          ? { onlyIf: new Headers({ "If-None-Match": "*" }) }
          : {}),
      });

      return { bucketName: bindingName, key: normalizedKey };
    },
  };
}
