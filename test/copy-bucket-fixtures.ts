import { createHash, randomUUID } from "node:crypto";

import type { TestContext } from "vitest";
import { z } from "zod";

import { DailyCopySchema } from "../src/core/contract/daily-copy-contract.ts";
import { joinedBytes } from "../src/core/contract/encoding.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { untilRetried } from "./job-fixtures.ts";
import { inOrder, jobLoopIdle, paste } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";

type Answer = (
  method: string,
  path: string,
  body: Uint8Array,
) => Promise<Response | null> | Response | null;

const NORMAL: Answer = () => null;

interface UnfinishedUpload {
  readonly path: string;
  readonly parts: Map<number, Uint8Array>;
}

const PARTS_BODY = /<PartNumber>(\d+)<\/PartNumber><ETag>([^<]+)<\/ETag>/gu;

function callOf(method: string, query: URLSearchParams): string {
  if (query.has("uploads")) return "CREATE";

  if (!query.has("uploadId")) return method;

  if (method === "PUT") return `PART ${String(query.get("partNumber"))}`;

  return method === "POST" ? "JOIN" : "ABORT";
}

const etagOf = (bytes: Uint8Array) => `"${createHash("md5").update(bytes).digest("hex")}"`;

function joined({ parts }: UnfinishedUpload, body: string): Uint8Array | null {
  const named = [...body.matchAll(PARTS_BODY)].map(([, part, etag]) => {
    const bytes = parts.get(Number(part));

    return bytes !== undefined && etagOf(bytes) === etag ? bytes : null;
  });

  return named.length === parts.size && named.every((bytes) => bytes !== null)
    ? joinedBytes(named)
    : null;
}

function partsAnswer(
  {
    objects,
    uploads,
  }: Readonly<{
    objects: Map<string, Uint8Array>;
    uploads: Map<string, UnfinishedUpload>;
  }>,
  call: string,
  { path, query, body }: Readonly<{ path: string; query: URLSearchParams; body: Uint8Array }>,
): Response | null {
  if (call === "CREATE") {
    const id = `upload+/=${String(uploads.size)}-${randomUUID()}`;

    uploads.set(id, { path, parts: new Map() });

    return new Response(`<R><UploadId>${id}</UploadId></R>`);
  }

  const id = query.get("uploadId");

  if (id === null) return null;

  const upload = uploads.get(id);

  if (upload?.path !== path) return new Response("<Code>NoSuchUpload</Code>", { status: 404 });

  if (call === "ABORT") {
    uploads.delete(id);

    return new Response(null, { status: 204 });
  }

  if (call !== "JOIN") {
    upload.parts.set(Number(query.get("partNumber")), body);

    return new Response(null, { headers: { etag: etagOf(body) } });
  }

  const whole = joined(upload, new TextDecoder().decode(body));

  if (whole === null) return new Response("<Code>InvalidPart</Code>", { status: 400 });

  objects.set(path, whole);
  uploads.delete(id);

  return new Response("<CompleteMultipartUploadResult/>");
}

export async function fakeBucket(t: TestContext) {
  const objects = new Map<string, Uint8Array>();
  const uploads = new Map<string, UnfinishedUpload>();
  const requests: Array<string> = [];
  const unsigned: Array<string> = [];
  const bucket = { objects, uploads, requests, unsigned, instead: NORMAL, url: "" };
  const server = await listening(async (request) => {
    const { method, headers } = request;
    const { pathname, searchParams: query } = new URL(request.url);
    const call = callOf(method, query);
    const line = `${call} ${pathname}`;

    requests.push(line);

    if (headers.get("authorization")?.startsWith("AWS4-HMAC-SHA256 ") !== true) unsigned.push(line);

    const body = new Uint8Array(await request.arrayBuffer());
    const instead = await bucket.instead(call, pathname, body);

    if (instead !== null) return instead;

    const ofParts = partsAnswer(bucket, call, { path: pathname, query, body });

    if (ofParts !== null) return ofParts;

    if (method === "PUT") {
      if (headers.get("content-length") === null) return new Response(null, { status: 411 });

      objects.set(pathname, body);

      return new Response(null);
    }

    if (method === "DELETE") {
      objects.delete(pathname);

      return new Response(null, { status: 204 });
    }

    const held = objects.get(pathname);

    return held === undefined
      ? new Response(null, { status: 404 })
      : new Response(null, { headers: { "content-length": String(held.length) } });
  });

  bucket.url = server.url;
  t.onTestFinished(() => server.stop());

  return bucket;
}

export type FakeBucket = Awaited<ReturnType<typeof fakeBucket>>;

export function heldOnce(bucket: FakeBucket, held: string) {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();

  bucket.instead = async (method) => {
    if (method === held) {
      bucket.instead = NORMAL;
      reached.resolve();
      await released.promise;
    }

    return null;
  };

  return { reached: reached.promise, release: released.resolve };
}

export async function instanceCopyingTo(t: TestContext, { url }: Pick<FakeBucket, "url">) {
  const instance = await Instance.start({
    secretKey: SECRET_KEY,
    variables: {
      THREADSIFT_BACKUP_ENDPOINT: url,
      THREADSIFT_BACKUP_BUCKET: "copies",
      THREADSIFT_BACKUP_ACCESS_KEY_ID: "copy-key-id",
      THREADSIFT_BACKUP_SECRET_ACCESS_KEY: "copy-secret-key",
    },
  });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return instance;
}

const ItemIdSchema = z.object({ id: z.number() }).transform(({ id }) => id);

export async function itemsKept(instance: Instance, size: number): Promise<void> {
  const ids = instance.database.rows(ItemIdSchema, "select id from items order by id desc");
  const highest = ids[0] ?? 0;
  const added = Array.from({ length: Math.max(0, size - ids.length) }, (_, at) => highest + at + 1);

  await inOrder(added, async (at) => {
    await paste(instance, `kept-${String(at)}`, { title: `Kept ${String(at)}` });
  });
  await inOrder(ids.slice(size), async (id) => {
    await instance.send("DELETE", `/api/v1/items/${String(id)}`);
  });
}

export async function libraryCopyingTo(
  t: TestContext,
  bucket: Pick<FakeBucket, "url">,
  size = 1,
): Promise<Instance> {
  const instance = await instanceCopyingTo(t, bucket);

  await itemsKept(instance, size);

  return instance;
}

const CopySchema = z
  .object({ state: z.string(), copy_state: z.string(), failure: z.string().nullable() })
  .transform(({ state, copy_state: copy, failure }) =>
    failure === null ? `${state} ${copy}` : `${state} ${copy} ${failure}`,
  );

export const copiesIn = ({ database }: Instance) =>
  database.rows(
    CopySchema,
    "select state, copy_state, failure from exports where copy_url is not null order by id",
  );

export const copyStatus = (instance: Instance) =>
  instance.read("GET", "/api/daily-copy", DailyCopySchema);

export async function tickAfter(instance: Instance, ms: number): Promise<void> {
  instance.database.script(`
    update exports set created_at = created_at - ${String(ms)}, finished_at = finished_at - ${String(ms)}, updated_at = updated_at - ${String(ms)};
    update scheduled_runs set last_run_at = last_run_at - ${String(ms)};
  `);
  await instance.tick();
}

export async function copiedAfter(instance: Instance, ms = 0): Promise<void> {
  await tickAfter(instance, ms);
  await jobLoopIdle(instance);
}

export async function copiedAtOnce(instance: Instance, copies: number): Promise<void> {
  await inOrder(
    Array.from({ length: copies }, (_, at) => at),
    async () => {
      instance.database.exec("update exports set copy_layout = 'of the build before'");
      await copiedAfter(instance, MINUTE_MS);
    },
  );
}

export const untilCopyEnds = (instance: Instance) =>
  untilRetried(
    instance,
    "export",
    "the copy has ended",
    () => Promise.resolve(copiesIn(instance).at(-1) ?? ""),
    (copy) => /^(?:failed|removing|expired) /u.test(copy),
  );
