import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import {
  ExportStatusSchema,
  NO_TALLY,
  REPLACED_ATTEMPTS,
} from "../src/core/contract/export-contract.ts";
import type { UnownedJobKind } from "../src/core/contract/job-contract.ts";
import { SLICE_STATEMENTS } from "../src/features/export/core/export-end-slice.ts";
import { endOfSlice } from "../src/features/export/core/export-end.ts";
import { atClock } from "./clock-fixtures.ts";
import { AHEAD_MS, MIB, ahead, aheadAtRead, imagesOf, storeImages } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";

export { AHEAD_MS, ahead } from "./file-store-fixtures.ts";

const AttemptLineSchema = z.object({
  event: z.literal("job-attempt-failed"),
  kind: z.string(),
  attempt: z.number(),
});

const JobRowSchema = z.object({
  state: z.string(),
  attempts: z.number(),
  next_attempt_at: z.number(),
  wait_reason: z.string().nullable(),
  stale_requeues: z.number(),
});

export function jobRow(instance: Instance, id: number) {
  const [row] = instance.database.rows(
    JobRowSchema,
    "select state, attempts, next_attempt_at, wait_reason, stale_requeues from jobs where id = ?",
    id,
  );

  if (row === undefined) throw new Error(`no job ${String(id)}`);

  return row;
}

export function dueNow(instance: Instance, id: number): void {
  instance.database.exec("update jobs set next_attempt_at = 0 where id = ?", id);
}

export function requeued(instance: Instance, id: number, attempts?: number): void {
  instance.database.exec(
    "update jobs set state = 'queued', attempts = coalesce(?, attempts), next_attempt_at = 0, claim_expires = null where id = ?",
    attempts ?? null,
    id,
  );
}

export const jobAfterAttempts = (instance: Instance, id: number, attempts: number) =>
  until(
    `job ${String(id)} has spent ${String(attempts)} attempts`,
    () => jobRow(instance, id),
    (row) => row.attempts === attempts,
  );

function retryNow(instance: Instance, kind: UnownedJobKind): void {
  instance.database.exec(
    "update jobs set next_attempt_at = 0 where state = 'queued' and kind = ?",
    kind,
  );
  instance.core.jobs.wake();
}

export function untilRetried<Value, Done extends Value>(
  instance: Instance,
  kind: UnownedJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => value is Done,
  deadlineMs?: number,
): Promise<Done>;
export function untilRetried<Value>(
  instance: Instance,
  kind: UnownedJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs?: number,
): Promise<Value>;
export function untilRetried<Value>(
  instance: Instance,
  kind: UnownedJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs?: number,
): Promise<Value> {
  return until(
    `${what} after retries`,
    () => {
      retryNow(instance, kind);

      return read();
    },
    isDone,
    deadlineMs,
  );
}

export function loggedAttempts(t: TestContext, kind: string): () => ReadonlyArray<number> {
  const logged = t.mock.method(console, "error", () => {});

  return () =>
    logged.mock.calls.flatMap(({ arguments: args }) => {
      const line = AttemptLineSchema.safeParse(JSON.parse(String(args[0])));

      return line.success && line.data.kind === kind ? [line.data.attempt] : [];
    });
}

const RefusalLineSchema = z.object({
  event: z.literal("export-replacement-refused"),
  itemId: z.number().nullable(),
  reason: z.string(),
});

export function loggedRefusals(t: TestContext) {
  const logged = t.mock.method(console, "warn", () => {});

  return () =>
    logged.mock.calls.flatMap(({ arguments: args }) => {
      const line = RefusalLineSchema.safeParse(JSON.parse(String(args[0])));

      return line.success ? [{ itemId: line.data.itemId, reason: line.data.reason }] : [];
    });
}

export type Refusals = ReturnType<typeof loggedRefusals>;

export interface Pair {
  readonly itemId: number;
  readonly otherId: number;
}

const MISS_ROUNDS = 40;

const PART = /\/part-\d+-\d+$/u;

const PARTIAL_TOUCHES = 3;

const RESTART_READ = 4;

export const TaskSchema = z.object({ task_id: z.number() });

export async function refusedExport(
  instance: Instance,
  refusals: Refusals,
  expected: Readonly<{ itemId: number | null; reason: string }>,
): Promise<void> {
  assert.equal((await instance.send("POST", "/api/export")).status, 202);

  const status = await until(
    "the Export has stopped running",
    () => instance.read("GET", "/api/export", ExportStatusSchema),
    ({ state }) => state !== "running",
  );

  assert.deepEqual(
    [status.state, status.state === "failed" ? status.failure : null, refusals().at(-1)],
    ["failed", "replacement-refused", expected],
  );
}

async function refusedAfterPartial(
  t: TestContext,
  instance: Instance,
  refusals: Refusals,
  itemId: number,
): Promise<void> {
  const files = instance.core.files;
  const put = files.put.bind(files);
  const held = new RegExp(`/again/\\d+/items/${String(itemId)}/img-903-`, "u");
  const touches = { partial: 0, publish: 0 };
  const mocked = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    const text = PART.test(key) ? new TextDecoder("latin1").decode(bytes) : "";
    const touch = text.includes("/again/records/items.")
      ? "publish"
      : held.test(text) && touches.partial < PARTIAL_TOUCHES && "partial";

    if (touch !== false) {
      touches[touch] += 1;
      ahead(instance, [itemId], 1);
    }

    await put(key, bytes);
  });

  await storeImages(instance, imagesOf(itemId, 903, 2, 5 * MIB));
  ahead(instance, [itemId]);

  try {
    await refusedExport(instance, refusals, { itemId, reason: "attempts" });
    assert.deepEqual(touches, {
      partial: PARTIAL_TOUCHES,
      publish: REPLACED_ATTEMPTS - PARTIAL_TOUCHES,
    });
  } finally {
    mocked.mock.restore();
    ahead(instance, [itemId], -AHEAD_MS);
    instance.database.exec("delete from media where item_id = ?", itemId);
  }
}

export async function refusedOnMisses(
  t: TestContext,
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  await refusedAfterPartial(t, instance, refusals, itemId);

  const files = instance.core.files;
  const put = files.put.bind(files);
  let rounds = 0;
  const removeImage = await aheadAtRead(t, instance, imagesOf(otherId, 904, 1, 1), RESTART_READ);
  const mocked = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    if (PART.test(key) && rounds < MISS_ROUNDS) {
      rounds += 1;
      ahead(instance, [rounds % 2 === 1 ? itemId : otherId], 1);
    }

    await put(key, bytes);
  });

  ahead(instance, [itemId, otherId]);

  try {
    await refusedExport(instance, refusals, { itemId: otherId, reason: "attempts" });
    assert.equal(rounds, 2 * (REPLACED_ATTEMPTS - 1));
  } finally {
    await removeImage();
    mocked.mock.restore();
    ahead(instance, [itemId, otherId], -AHEAD_MS);
  }
}

const LISTED_AT = 4_000_000_000_000;

const FetchedSchema = z.object({ fetched_at: z.number() });

export async function assertChangedAfterEmptyListing(
  instance: Instance,
  itemId: number,
): Promise<void> {
  const [fetched] = instance.database.rows(
    FetchedSchema,
    "select fetched_at from items where id = ?",
    itemId,
  );
  const input = {
    naming: { exportId: 2 ** 30, part: 1, job: 1, attempt: 1 },
    seen: { items: [], digests: [] },
    root: "late",
    createdAt: LISTED_AT,
    position: 0,
    cursor: itemId - 1,
    used: 0,
    items: 0,
    statements: SLICE_STATEMENTS - 1,
    tally: NO_TALLY,
  };
  let reads = 0;
  const listed = await atClock(
    () => LISTED_AT + (reads++ === 0 ? 0 : 1000),
    () => endOfSlice(instance.core, input, 0),
  );

  instance.database.exec("update items set fetched_at = ? where id = ?", LISTED_AT + 500, itemId);

  try {
    const { cursor, position, replaced } = listed;
    const tally = { ...NO_TALLY, replaced };
    const done = await endOfSlice(
      instance.core,
      { ...input, cursor, position, statements: 0, tally },
      0,
    );

    assert.deepEqual(
      [listed.finished, done.finished, done.replaced.changedAfter],
      [false, true, 1],
    );
  } finally {
    instance.database.exec(
      "update items set fetched_at = ? where id = ?",
      fetched?.fetched_at ?? 0,
      itemId,
    );
  }
}
