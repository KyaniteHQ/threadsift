import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import {
  EXPORT_SLICE_ITEMS,
  ExportStatusSchema,
  NO_TALLY,
  REPLACED_TASK_IDS,
  StartedExportSchema,
  TASK_ROLE,
} from "../src/core/contract/export-contract.ts";
import { MAX_ATTEMPTS } from "../src/core/contract/job-contract.ts";
import {
  OBJECT_ROWS,
  PRIVATE_ROWS,
  SEEN_CHUNK_IDS,
  chunkList,
  chunkStore,
} from "../src/features/export/core/export-chunks.ts";
import type { ChunkKind, ChunkRow } from "../src/features/export/core/export-chunks.ts";
import { ExportReplacementRefused } from "../src/features/export/core/export-end-slice.ts";
import { endOfSlice } from "../src/features/export/core/export-end.ts";
import type { EndInput } from "../src/features/export/core/export-end.ts";
import { exportKeys } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { TaskSchema, loggedAttempts, untilRetried } from "./job-fixtures.ts";
import { entriesOf, recordLines } from "./zip-fixtures.ts";

export { assertOneTryPerRead } from "./export-miss-fixtures.ts";
export { loggedAttempts, untilRetried } from "./job-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const SPREAD = 2 * REPLACED_TASK_IDS + 2;

const RUNS = 23;

const MISSED_FROM = 1_000_000_000;

const OVERSIZED_MISSES = 140_000;

const misses = (count: number) =>
  Array.from({ length: count }, (_, at) => [MISSED_FROM + at, 1] as const);

const BUDGET_START = {
  naming: { exportId: 2 ** 30, part: 2, job: 1, attempt: 1 },
  seen: { items: [], digests: [] },
  root: "budget",
  createdAt: 0,
  position: 0,
  used: 0,
  items: 0,
  statements: 0,
};

const filler = (task: number) => (_: undefined, at: number) => [task + 1 + at, 0, TASK_ROLE.kept];

const near = (id: number) =>
  Array.from({ length: SEEN_CHUNK_IDS }, (_, at) => id - SEEN_CHUNK_IDS + 1 + at);

type Seed = readonly [ChunkKind, ReadonlyArray<ChunkRow>];

async function seededChunks(instance: Instance, seeds: ReadonlyArray<Seed>) {
  const store = chunkStore(instance.core.files, { ...BUDGET_START.naming, part: 1 });
  const chunks = await Promise.all(
    seeds.map(async ([kind, rows]) => {
      const list = chunkList(store, kind, []);

      await list.append(rows);

      return list.flush();
    }),
  );

  await Promise.all(store.objects().map(({ key, bytes }) => instance.core.files.put(key, bytes)));

  return { chunks, counts: new Map(chunks.flat().map(({ key, count }) => [key, count])) };
}

function scatteredTasks(instance: Instance, last: number) {
  instance.database.exec(
    "create table spread as select * from ai_tasks where id in (select task_id from digests where item_id <= ? order by item_id desc limit 40)",
    last,
  );
  instance.database.exec("update spread set id = id * ?", SPREAD);
  instance.database.exec("insert into ai_tasks select * from spread");
  instance.database.exec(
    "update digests set task_id = task_id * ? where task_id * ? in (select id from spread)",
    SPREAD,
    SPREAD,
  );

  const ids = instance.database.rows(RowSchema, "select id from spread order by id");
  const [first] = instance.database.rows(
    RowSchema,
    "select item_id, task_id from digests where task_id in (select id from spread) order by item_id limit 1",
  );

  return {
    ids: ids.map(({ id }) => Number(id)),
    item: Number(first?.["item_id"]),
    task: Number(first?.["task_id"]),
  };
}

async function measuredSlice(
  t: TestContext,
  instance: Instance,
  input: Readonly<EndInput>,
  counts: Map<string, number>,
) {
  const get = t.mock.method(instance.core.files, "get");
  const ended = await endOfSlice(instance.core, input, 0);
  const { taskChunks, seenItems, seenDigests } = ended.replaced;
  const listed = new Map(
    [...taskChunks, ...seenItems, ...seenDigests].map(({ key, count }) => [key, count]),
  );
  const read = get.mock.calls.map(({ arguments: [key] }) => counts.get(key));
  const written = ended.objects.map(({ key }) => listed.get(key));
  const units = [...read, ...written].reduce<number>(
    (sum, rows) => sum + (rows === undefined ? 0 : rows + OBJECT_ROWS),
    0,
  );

  get.mock.restore();
  await Promise.all(ended.objects.map(({ key, bytes }) => instance.core.files.put(key, bytes)));
  for (const { key } of ended.objects) counts.set(key, listed.get(key) ?? 0);

  return { ended, units };
}

export async function assertTaskChunkBudget(
  t: TestContext,
  instance: Instance,
  clones: number,
): Promise<void> {
  const { ids, item, task } = scatteredTasks(instance, clones);
  const run = near(task).map((id) => [id === task ? task + 1 : id, 1]);
  const { chunks, counts } = await seededChunks(instance, [
    ["tasks", ids.flatMap((id) => Array.from({ length: REPLACED_TASK_IDS }, filler(id)))],
    ["seen-items", near(item).map((id) => [id, 0])],
    ["seen-digests", near(item).map((id) => [id, task])],
    ...Array.from({ length: RUNS }, () => ["task-runs", run] as const),
  ]);
  const [taskChunks = [], seenItems = [], seenDigests = [], ...taskRuns] = chunks;
  const replaced = {
    ...NO_TALLY.replaced,
    taskChunks,
    seenItems,
    seenDigests,
    taskRuns,
    misses: misses(4 * EXPORT_SLICE_ITEMS + 1),
  };
  const start = { ...BUDGET_START, cursor: item - 1, tally: { ...NO_TALLY, replaced } };
  const oversized = { ...NO_TALLY, replaced: { ...replaced, misses: misses(OVERSIZED_MISSES) } };

  await assert.rejects(
    endOfSlice(instance.core, { ...start, tally: oversized }, 0),
    (error) => error instanceof ExportReplacementRefused && error.reason === "tally",
  );

  const paused = await measuredSlice(t, instance, start, counts);
  const { cursor, position, replaced: held } = paused.ended;
  const naming = { ...BUDGET_START.naming, job: 2 };
  const tally = { ...NO_TALLY, replaced: held };
  const resumed = await measuredSlice(
    t,
    instance,
    { ...start, naming, cursor, position, tally },
    counts,
  );
  const published = resumed.ended.published.map(([id]) => id);
  const { partial } = held;

  instance.database.exec("drop table spread");
  await instance.core.files.delete([...counts.keys()]);
  assert.deepEqual(
    {
      paused: [paused.ended.published.length, partial?.id, partial?.stage, partial?.refs[0]],
      resumed: [published[0], published.length > 1 && published.length < ids.length],
      units: [paused.units <= PRIVATE_ROWS, resumed.units <= PRIVATE_ROWS],
      misses: resumed.ended.replaced.misses,
    },
    {
      paused: [0, item, "publish", RUNS],
      resumed: [item, true],
      units: [true, true],
      misses: replaced.misses,
    },
    JSON.stringify({ units: [paused.units, resumed.units], published: published.length }),
  );
}

const RunRowsSchema = z.array(z.tuple([z.number(), z.number()]));

const STRAY_PIECE = /\/(?:part|dir|tail)-(?:\d+-)?(\d+)$/u;

const STOP_FIRST_RUN = `create trigger stop_first_run before update of tally on exports
  when coalesce(json_array_length(old.tally, '$.replaced.taskRuns'), 0) = 0
    and json_array_length(new.tally, '$.replaced.taskRuns') > 0
    and (select attempts from jobs where kind = 'export' and state = 'running') = 0
  begin select raise(abort, 'The checkpoint after the first run of task references failed'); end`;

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

    const [job = 0, attempt = 0] = key.split("-").slice(-2).map(Number);

    stopped ??= job * (MAX_ATTEMPTS + 1) + attempt;
  });

  return {
    ready: async (deadlineMs: number) => {
      instance.database.exec(STOP_FIRST_RUN);

      const answer = await instance.send("POST", "/api/export");
      const { id } = StartedExportSchema.parse(JSON.parse(answer.body));
      const status = () => instance.read("GET", "/api/export", ExportStatusSchema);

      try {
        await untilRetried(
          instance,
          "export",
          "a ready Export",
          status,
          (s) => s.state === "ready",
          deadlineMs,
        );
      } finally {
        instance.database.exec("drop trigger if exists stop_first_run");
      }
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
