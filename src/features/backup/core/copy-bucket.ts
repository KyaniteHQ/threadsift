import { AwsV4Signer } from "aws4fetch";

import type { CopyBucket } from "../../../core/contract/daily-copy-contract.ts";
import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import { REQUEST_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { readPrefix } from "../../../core/kernel/capped.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { Network } from "../../../core/kernel/network.ts";

export const UPLOAD_DEADLINE_MS = EXPORT_SLICE_DEADLINE_MS - 4 * REQUEST_DEADLINE_MS;

const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

const NOT_FOUND = 404;

const ANSWER_BYTES = 64 * 1024;

const UPLOAD_NAME = /<UploadId>([^<&\s]+)<\/UploadId>/u;

const ZIP = { "content-type": "application/zip" } as const;

export class CopyRefused extends Error {}

type BucketNetwork = Pick<Network, "request">;

interface Sent {
  readonly method: "HEAD" | "PUT" | "POST" | "DELETE";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: ReadableStream<Uint8Array> | string;
  readonly signal?: AbortSignal;
  readonly mayBeMissing?: boolean;
}

export interface SizedUpload {
  readonly size: number;
  readonly body: () => ReadableStream<Uint8Array>;
}

export interface OpenUpload {
  readonly url: string;
  readonly id: string;
}

async function answered(
  { request }: BucketNetwork,
  { accessKeyId, secretAccessKey }: CopyBucket,
  { method, url, headers = {}, body, signal, mayBeMissing = false }: Sent,
): Promise<Response> {
  const signed = await new AwsV4Signer({
    method,
    url,
    headers,
    accessKeyId,
    secretAccessKey,
    service: "s3",
  }).sign();
  const response = await request(url, {
    ...(body === undefined ? null : { body, duplex: "half" as const }),
    method,
    headers: signed.headers,
    signal: signal ?? AbortSignal.timeout(REQUEST_DEADLINE_MS),
  });

  if (response.ok || (mayBeMissing && response.status === NOT_FOUND)) return response;

  await response.body?.cancel();
  report("daily-copy-bucket-refusal", { method, status: response.status });

  if (REFUSED_STATUSES.has(response.status)) {
    throw new CopyRefused(`The bucket refused ${method} with ${String(response.status)}`);
  }

  throw new Error(`The bucket answered ${method} with ${String(response.status)}`);
}

async function headersOf(
  network: BucketNetwork,
  bucket: CopyBucket,
  sent: Sent,
): Promise<Response> {
  const response = await answered(network, bucket, sent);

  await response.body?.cancel();

  return response;
}

async function textOf(network: BucketNetwork, bucket: CopyBucket, sent: Sent): Promise<string> {
  const { body } = await answered(network, bucket, sent);

  return body === null ? "" : new TextDecoder().decode(await readPrefix(body, ANSWER_BYTES));
}

function ofUpload({ url, id }: OpenUpload, part?: number): string {
  const query = new URLSearchParams({ uploadId: id });

  if (part !== undefined) query.set("partNumber", String(part));

  return `${url}?${query.toString()}`;
}

export async function storedLength(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
): Promise<string | null> {
  const response = await headersOf(network, bucket, {
    method: "HEAD",
    url,
    mayBeMissing: true,
  });

  return response.ok ? (response.headers.get("content-length") ?? "unknown") : null;
}

export async function storeObject(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
  { size, body }: SizedUpload,
): Promise<void> {
  const length = String(size);

  if ((await storedLength(network, bucket, url)) === length) return;

  await headersOf(network, bucket, {
    method: "PUT",
    url,
    headers: { ...ZIP, "content-length": length },
    body: body(),
    signal: AbortSignal.timeout(UPLOAD_DEADLINE_MS),
  });
  await requireLength(network, bucket, url, size);
}

export async function requireLength(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
  size: number,
): Promise<void> {
  const length = String(size);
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
  await headersOf(network, bucket, { method: "DELETE", url });
}

export async function uploadOpened(
  network: BucketNetwork,
  bucket: CopyBucket,
  url: string,
): Promise<OpenUpload> {
  const answer = await textOf(network, bucket, {
    method: "POST",
    url: `${url}?uploads`,
    headers: ZIP,
  });
  const id = UPLOAD_NAME.exec(answer)?.[1];

  if (id === undefined) throw new Error("The bucket opened an upload without naming it");

  return { url, id };
}

export async function partStored(
  network: BucketNetwork,
  bucket: CopyBucket,
  upload: OpenUpload,
  { part, size, body, signal }: SizedUpload & Readonly<{ part: number; signal: AbortSignal }>,
): Promise<string> {
  const { headers } = await headersOf(network, bucket, {
    method: "PUT",
    url: ofUpload(upload, part),
    headers: { "content-length": String(size) },
    body: body(),
    signal,
  });
  const etag = headers.get("etag");

  if (etag === null || etag === "") throw new Error("The bucket took a part without an ETag");

  return etag;
}

function partsListed(etags: ReadonlyArray<string>): string {
  const parts = etags.map((etag, at) => {
    const text = etag.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

    return `<Part><PartNumber>${String(at + 1)}</PartNumber><ETag>${text}</ETag></Part>`;
  });

  return `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${parts.join("")}</CompleteMultipartUpload>`;
}

export async function partsJoined(
  network: BucketNetwork,
  bucket: CopyBucket,
  upload: OpenUpload,
  etags: ReadonlyArray<string>,
): Promise<void> {
  const { body } = await answered(network, bucket, {
    method: "POST",
    url: ofUpload(upload),
    headers: { "content-type": "application/xml" },
    body: partsListed(etags),
    signal: AbortSignal.timeout(UPLOAD_DEADLINE_MS),
  });

  await body?.pipeTo(new WritableStream());
}

export async function uploadAborted(
  network: BucketNetwork,
  bucket: CopyBucket,
  upload: OpenUpload,
  { mayBeMissing }: Readonly<{ mayBeMissing: boolean }>,
): Promise<void> {
  await headersOf(network, bucket, { method: "DELETE", url: ofUpload(upload), mayBeMissing });
}
