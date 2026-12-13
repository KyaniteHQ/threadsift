import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import { ExportStatusSchema, REPLACED_ATTEMPTS } from "../src/core/contract/export-contract.ts";
import type { UnownedJobKind } from "../src/core/contract/job-contract.ts";
import { downloadedManifest, downloadedZip, readyExport } from "./export-restore-fixtures.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { entriesOf } from "./zip-fixtures.ts";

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

type Refusals = ReturnType<typeof loggedRefusals>;

interface Pair {
  readonly itemId: number;
  readonly otherId: number;
}

const AHEAD_MS = 3_600_000;

const MISS_ROUNDS = 40;

const PART = /\/part-\d+-\d+$/u;

const AGAIN_ITEMS = /\/again\/records\/items\.\d+\.jsonl$/u;

function ahead(instance: Instance, ids: ReadonlyArray<number>, ms = AHEAD_MS): void {
  for (const id of ids) {
    instance.database.exec("update items set fetched_at = fetched_at + ? where id = ?", ms, id);
  }
}

async function refusedExport(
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

export async function refusedOnFileKey(
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  const key = `items/${String(otherId)}/img-1-0-${"9".repeat(250)}.png`;

  instance.database.exec(
    "insert into media (item_id, kind, source_url, position, outcome, reason, file_key) values (?, 'image', ?, 99, 'failed', 'too-large', ?)",
    otherId,
    `https://example.com/${key}`,
    key,
  );
  assert.equal((await downloadedManifest(instance, (await readyExport(instance)).id)).format, 1);
  ahead(instance, [itemId]);
  await refusedExport(instance, refusals, { itemId: otherId, reason: "file-key" });
  ahead(instance, [itemId], -AHEAD_MS);
  instance.database.exec("delete from media where file_key = ?", key);
}

const HeldSchema = z.object({
  id: z.number(),
  title: z.string().nullable(),
  post_text: z.string().nullable(),
  post_text_key: z.string().nullable(),
});

export async function refusedOnGuard(
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  const held = instance.database.rows(
    HeldSchema,
    "select id, title, post_text, post_text_key from items where id in (?, ?)",
    itemId,
    otherId,
  );
  const titled = (id: number, length: number) => {
    instance.database.exec("update items set title = ? where id = ?", "t".repeat(length), id);
  };

  instance.database.exec(
    "update items set post_text = 'A short text.', post_text_key = null where id = ?",
    itemId,
  );
  ahead(instance, [itemId, otherId]);
  titled(itemId, 550_000);
  titled(otherId, 550_000);

  const entries = await entriesOf(await downloadedZip(instance, (await readyExport(instance)).id));

  assert.equal([...entries.keys()].filter((name) => AGAIN_ITEMS.test(name)).length, 2);
  titled(itemId, 1_100_000);
  await refusedExport(instance, refusals, { itemId, reason: "stamp" });
  ahead(instance, [itemId, otherId], -AHEAD_MS);

  for (const { id, title, post_text: text, post_text_key: textKey } of held) {
    instance.database.exec(
      "update items set title = ?, post_text = ?, post_text_key = ? where id = ?",
      title,
      text,
      textKey,
      id,
    );
  }
}

export async function refusedOnMisses(
  t: TestContext,
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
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

export async function refusedOnSharedTask(
  t: TestContext,
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  const files = instance.core.files;
  const get = files.get.bind(files);
  let deleted = false;

  instance.database.exec(
    "update digests set task_id = (select task_id from digests where item_id = ?) where item_id = ?",
    itemId,
    otherId,
  );

  const mocked = t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

    if (name === postTextKey(itemId) && !deleted) {
      deleted = true;
      assert.equal((await instance.send("DELETE", `/api/items/${String(otherId)}`)).status, 204);
    }

    return body;
  });

  ahead(instance, [itemId]);

  try {
    await refusedExport(instance, refusals, { itemId, reason: "task-shared" });
  } finally {
    mocked.mock.restore();
    ahead(instance, [itemId], -AHEAD_MS);
  }
}
