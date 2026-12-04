import { Readable } from "node:stream";

import { DefaultAzureCredential } from "@azure/identity";
import {
  BlobServiceClient,
  type ContainerClient,
  RestError,
} from "@azure/storage-blob";

import { readEnv, type EnvSource } from "../../utils/env.ts";
import { ServiceConfigurationError } from "../service-config.ts";
import { hasAzureStorageConfig } from "./driver.ts";
import {
  normalizeStorageKey,
  type StorageObjectHead,
  StorageObjectNotFoundError,
  type StorageService,
} from "./types.ts";

// Azure Blob Storage, in a private container: nothing in it has a public URL,
// and every read goes through the app, which checks who is asking first.
//
// Credentials, in this order:
// - AZURE_STORAGE_CONNECTION_STRING, for Azurite in development;
// - otherwise AZURE_STORAGE_ACCOUNT_URL with Microsoft Entra ID
//   (DefaultAzureCredential): a managed identity on Azure, picked by
//   AZURE_CLIENT_ID when it is user-assigned, or `az login` locally. The
//   identity needs "Storage Blob Data Contributor" on the container.
//
// AZURE_STORAGE_CONTAINER names the container (default "signudoc").

const DEFAULT_CONTAINER_NAME = "signudoc";

/**
 * The part of the SDK's ContainerClient this driver uses, so tests can put a
 * fake in its place.
 */
export type AzureContainerClient = Pick<
  ContainerClient,
  "containerName" | "getBlockBlobClient"
>;

type CreateAzureStorageServiceOptions = {
  client?: AzureContainerClient;
  env?: EnvSource;
};

function createContainerClient(env: EnvSource): AzureContainerClient {
  const containerName =
    readEnv(env, "AZURE_STORAGE_CONTAINER") ?? DEFAULT_CONTAINER_NAME;
  const connectionString = readEnv(env, "AZURE_STORAGE_CONNECTION_STRING");

  if (connectionString) {
    return BlobServiceClient.fromConnectionString(
      connectionString,
    ).getContainerClient(containerName);
  }

  const accountUrl = readEnv(env, "AZURE_STORAGE_ACCOUNT_URL");

  if (!accountUrl) {
    throw new ServiceConfigurationError("storage", [
      "AZURE_STORAGE_ACCOUNT_URL",
    ]);
  }

  const managedIdentityClientId = readEnv(env, "AZURE_CLIENT_ID");

  return new BlobServiceClient(
    accountUrl,
    new DefaultAzureCredential(
      managedIdentityClientId ? { managedIdentityClientId } : undefined,
    ),
  ).getContainerClient(containerName);
}

function isNotFound(error: unknown): boolean {
  return error instanceof RestError
    ? error.statusCode === 404
    : (error as { statusCode?: number } | null)?.statusCode === 404;
}

function statusCodeOf(error: unknown): number | undefined {
  return (error as { statusCode?: number } | null)?.statusCode;
}

export function createAzureStorageService({
  client,
  env = process.env,
}: CreateAzureStorageServiceOptions = {}): StorageService {
  if (!client && !hasAzureStorageConfig(env)) {
    throw new ServiceConfigurationError("storage", [
      "AZURE_STORAGE_ACCOUNT_URL",
    ]);
  }

  const container = client ?? createContainerClient(env);
  const bucketName = container.containerName;

  function blobFor(key: string) {
    const normalizedKey = normalizeStorageKey(key);

    return { blob: container.getBlockBlobClient(normalizedKey), normalizedKey };
  }

  async function headObject(key: string): Promise<StorageObjectHead> {
    const { blob, normalizedKey } = blobFor(key);

    try {
      const properties = await blob.getProperties();

      return {
        bucketName,
        contentLength: properties.contentLength,
        contentType: properties.contentType,
        etag: properties.etag,
        exists: true,
        key: normalizedKey,
      };
    } catch (error) {
      if (isNotFound(error)) {
        return { bucketName, exists: false, key: normalizedKey };
      }

      throw error;
    }
  }

  async function download(key: string) {
    const { blob, normalizedKey } = blobFor(key);

    try {
      return { normalizedKey, response: await blob.download() };
    } catch (error) {
      if (isNotFound(error)) {
        throw new StorageObjectNotFoundError(normalizedKey);
      }

      throw error;
    }
  }

  return {
    async deleteObject(key) {
      // Like the other drivers, deleting what is not there is not an error.
      await blobFor(key).blob.deleteIfExists({ deleteSnapshots: "include" });
    },
    async getObject(key) {
      const { normalizedKey, response } = await download(key);
      const stream = response.readableStreamBody;
      const chunks: Buffer[] = [];

      if (stream) {
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
      }

      const body = new Uint8Array(Buffer.concat(chunks));

      return {
        body,
        bucketName,
        contentLength: body.byteLength,
        contentType: response.contentType,
        etag: response.etag,
        key: normalizedKey,
      };
    },
    async getObjectStream(key) {
      const { normalizedKey, response } = await download(key);
      const nodeStream = response.readableStreamBody;
      const stream = nodeStream
        ? (Readable.toWeb(
            Readable.from(nodeStream),
          ) as ReadableStream<Uint8Array>)
        : new ReadableStream<Uint8Array>({
            start(controller) {
              controller.close();
            },
          });

      return {
        bucketName,
        contentLength: response.contentLength,
        contentType: response.contentType,
        key: normalizedKey,
        stream,
      };
    },
    headObject,
    async putObject(input) {
      const { blob, normalizedKey } = blobFor(input.key);

      try {
        await blob.uploadData(
          Buffer.from(
            input.body.buffer,
            input.body.byteOffset,
            input.body.byteLength,
          ),
          {
            blobHTTPHeaders: { blobContentType: input.contentType },
            // Azure itself refuses the second write when the caller asked
            // for what is there to be kept, so of two writers that arrive
            // together exactly one is kept.
            ...(input.keepExisting ? { conditions: { ifNoneMatch: "*" } } : {}),
          },
        );
      } catch (error) {
        const status = statusCodeOf(error);

        // 409 (BlobAlreadyExists) or 412 (condition not met) usually mean
        // something is already stored under the key, which is what
        // keepExisting asks for. Other conflicts (a lease, a container being
        // deleted) share those codes, so only a blob that is really there
        // turns the error into success.
        if (
          !input.keepExisting ||
          (status !== 409 && status !== 412) ||
          !(await headObject(normalizedKey)).exists
        ) {
          throw error;
        }
      }

      return { bucketName, key: normalizedKey };
    },
  };
}
