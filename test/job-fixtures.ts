import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import {
  ExportStatusSchema,
  REPLACED_ATTEMPTS,
  StartedExportSchema,
} from "../src/core/contract/export-contract.ts";
import { MAX_ATTEMPTS } from "../src/core/contract/job-contract.ts";
import type { UnownedJobKind } from "../src/core/contract/job-contract.ts";
import { AHEAD_MS, MIB, ahead, exportKeys, imagesOf, storeImages } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { entriesOf, recordLines } from "./zip-fixtures.ts";

export { AHEAD_MS, ahead } from "./file-store-fixtures.ts";
export { assertTaskChunkBudget } from "./replaced-zip-sets.ts";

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
): Promise<Done>;
export function untilRetried<Value>(
  instance: Instance,
  kind: UnownedJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
): Promise<Value>;
export function untilRetried<Value>(
  instance: Instance,
  kind: UnownedJobKind,
  what: string,
  read: () => Promise<Value>,
  isDone: (value: Value) => boolean,
): Promise<Value> {
  return until(
    `${what} after retries`,
    () => {
      retryNow(instance, kind);

      return read();
    },
    isDone,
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
      publish: Math.ceil((REPLACED_ATTEMPTS - PARTIAL_TOUCHES) / 2),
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
  const mocked = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    if (PART.test(key) && rounds < MISS_ROUNDS) {
      rounds += 1;
      ahead(instance, [rounds % 2 === 1 ? itemId : otherId], 1);
    }

    await put(key, bytes);
  });

  ahead(instance, [itemId, otherId]);

  try {
    await refusedExport(instance, refusals, { itemId, reason: "attempts" });
    assert.equal(rounds, 2 * REPLACED_ATTEMPTS - 1);
  } finally {
    mocked.mock.restore();
    ahead(instance, [itemId, otherId], -AHEAD_MS);
  }
}

const RunRowsSchema = z.array(z.tuple([z.number(), z.number()]));

const STRAY_PIECE = /\/(?:part|dir|tail)-(?:\d+-)?(\d+)$/u;

const sorted = (list: ReadonlyArray<number>) => list.toSorted((left, right) => left - right);

const heldRuns = (instance: Instance) =>
  instance.database.rows(
    z.object({ key: z.string() }),
    "select json_extract(chunk.value, '$.key') as key from exports, json_each(tally, '$.replaced.taskRuns') as run, json_each(run.value) as chunk where exports.id = (select max(id) from exports)",
  );

export function restartedOnFirstRun(t: TestContext, instance: Instance) {
  const files = instance.core.files;
  const put = files.put.bind(files);
  const attempts = loggedAttempts(t, "export");
  const stored = new Map<string, string>();
  let held: ReadonlyArray<{ key: string }> = [];
  let stopped: number | null = null;

  t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    held = [heldRuns(instance)].find((runs) => runs.length > 0) ?? held;
    await put(key, bytes);
    if (!key.includes("/task-runs-")) return;

    stored.set(key, new TextDecoder().decode(bytes));
    if (stopped !== null) return;

    const [job = 0, attempt = 0] = key.split("-").slice(-2).map(Number);

    stopped = job * (MAX_ATTEMPTS + 1) + attempt;
    throw new Error("The slice stopped after it stored its run of task references");
  });

  return {
    ready: async () => {
      const answer = await instance.send("POST", "/api/export");
      const { id } = StartedExportSchema.parse(JSON.parse(answer.body));
      const status = () => instance.read("GET", "/api/export", ExportStatusSchema);

      await untilRetried(instance, "export", "a ready Export", status, (s) => s.state === "ready");
      const keys = await exportKeys(instance, id);

      await files.delete(keys.filter((key) => Number(STRAY_PIECE.exec(key)?.[1]) === stopped));

      return { id };
    },
    assertCounted: async (zip: Uint8Array) => {
      const runs = held
        .flatMap(({ key }) => RunRowsSchema.parse(JSON.parse(stored.get(key) ?? "[]")))
        .flatMap(([task, count]) => Array.from({ length: count }, () => task));
      const tasks = recordLines(await entriesOf(zip), "digests").map(
        (line) => TaskSchema.parse(JSON.parse(line)).task_id,
      );

      assert.deepEqual([attempts(), held.length > 1], [[1], true], `${String(held.length)} runs`);
      assert.deepEqual(sorted(runs), sorted(tasks));
    },
  };
}
