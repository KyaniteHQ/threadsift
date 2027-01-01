import { AwsV4Signer } from "aws4fetch";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import { REQUEST_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { Network } from "../../../core/kernel/network.ts";

const UPLOAD_DEADLINE_MS = EXPORT_SLICE_DEADLINE_MS - 4 * REQUEST_DEADLINE_MS;

const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

const NOT_FOUND = 404;

export class CopyRefused extends Error {}

type BucketNetwork = Pick<Network, "request">;

interface Sent {
  readonly method: "HEAD" | "PUT" | "DELETE";
  readonly url: string;
  readonly upload?: Readonly<{ body: ReadableStream<Uint8Array>; size: number }>;
}

async function answered(
  { request }: BucketNetwork,
  { accessKeyId, secretAccessKey }: CopyBucket,
  { method, url, upload }: Sent,
): Promise<Response> {
  const headers =
    upload === undefined
      ? {}
      : { "content-type": "application/zip", "content-length": String(upload.size) };
  const signed = await new AwsV4Signer({
    method,
    url,
    headers,
    accessKeyId,
    secretAccessKey,
    service: "s3",
  }).sign();
  const streamed = upload === undefined ? {} : { body: upload.body, duplex: "half" as const };
  const response = await request(url, {
    ...streamed,
    method,
    headers: signed.headers,
    signal: AbortSignal.timeout(upload === undefined ? REQUEST_DEADLINE_MS : UPLOAD_DEADLINE_MS),
  });

  await response.body?.cancel();

  if (response.ok || (method === "HEAD" && response.status === NOT_FOUND)) return response;

  report("daily-copy-bucket-refusal", { method, status: response.status });

  if (REFUSED_STATUSES.has(response.status)) {
    throw new CopyRefused(`The bucket refused ${method} with ${String(response.status)}`);
  }

  throw new Error(`The bucket answered ${method} with ${String(response.status)}`);
}

export async function storedLength(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
): Promise<string | null> {
  const response = await answered(network, bucket, { method: "HEAD", url });

  return response.ok ? (response.headers.get("content-length") ?? "unknown") : null;
}

export async function storeObject(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
  { size, body }: Readonly<{ size: number; body: () => ReadableStream<Uint8Array> }>,
): Promise<void> {
  const length = String(size);

  if ((await storedLength(network, bucket, url)) === length) return;

  await answered(network, bucket, {
    method: "PUT",
    url,
    upload: { body: body(), size },
  });

  const stored = await storedLength(network, bucket, url);

  if (stored !== length) {
    throw new Error(`The bucket holds ${String(stored)} bytes of a copy of ${length}`);
  }
}

export async function deleteObject(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
): Promise<void> {
  await answered(network, bucket, { method: "DELETE", url });
}
