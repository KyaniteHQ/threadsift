import assert from "node:assert/strict";

import {
  ATTEMPT_TABLES,
  NO_TALLY,
  REPLACED_TASK_IDS,
  TASK_ROLE,
} from "../src/core/contract/export-contract.ts";
import {
  KEPT_PASS_IDS,
  RESTORE_RESCAN_ENTRIES,
} from "../src/core/contract/restore-check-contract.ts";
import {
  OBJECT_ROWS,
  PRIVATE_ROWS,
  chunkList,
  chunkStore,
} from "../src/features/export/core/export-chunks.ts";
import { endOfSlice } from "../src/features/export/core/export-end.ts";
import { ManifestSchema } from "../src/features/export/core/export-format.ts";
import { firstLongText } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { postTextKey, storedBytes } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import {
  RowSchema,
  WINNING_TEXT,
  againPath,
  jsonl,
  retitled,
  rowsOf,
  taskOf,
  withAgainLines,
  withKeptItems,
  withLine,
  withReplaced,
  withSplitRecords,
} from "./replaced-zip-fixtures.ts";
import type { Replacement, Row } from "./replaced-zip-fixtures.ts";
import {
  TEXT,
  entryOf,
  linesOf,
  manifestOf,
  rootOf,
  withEntry,
  withManifest,
  withMovedLine,
  withRecordLines,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const KEPT_IDS = Array.from({ length: KEPT_PASS_IDS + 8 }, (_, at) => 5000 + at);

export const RESCAN_FILES = RESTORE_RESCAN_ENTRIES + 8;

const DANGLING = 999_999;

const SPREAD = 2 * REPLACED_TASK_IDS + 2;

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

const ABANDONED_TITLE = "The abandoned title";

const ABANDONED_TEXT = "The abandoned long text.";

const CHILD_TABLES = ATTEMPT_TABLES.filter((table) => table !== "ai_tasks");

const ownerless = (table: string, row: Row): Row =>
  table === "ai_tasks" ? { ...row, item_id: null } : retitled(table, row);

const split = (zip: Entries) => withSplitRecords(zip, "ai_tasks", RESCAN_FILES);

function lineOf(lines: ReadonlyArray<string>, id: number): string {
  const line = lines.find((held) => RowSchema.parse(JSON.parse(held))["id"] === id);

  assert.ok(line !== undefined, `the records hold the AI task ${String(id)}`);

  return line;
}

function withTaskLine(entries: Entries, id: number, copied: number | null): Entries {
  return withRecordLines(entries, "ai_tasks", (lines) => {
    const old = lineOf(lines, id);
    const copy = copied === null ? [] : [lineOf(lines, copied)];

    return lines.flatMap((line) => (line === old ? copy : [line]));
  });
}

function withOpenWork(entries: Entries, id: number): Entries {
  return withManifest(
    withLine(entries, "items", id, (row) => ({ ...row, open_work: "digest" })),
    (manifest) => ({ ...manifest, openItems: (manifest.openItems ?? 0) + 1 }),
  );
}

function abandonedRows(entries: Entries, id: number) {
  const owned = (table: string) => rowsOf(entries, table).filter((row) => row["item_id"] === id);
  const tagged = new Set(owned("item_tags").map((row) => row["tag_id"]));
  const tag = rowsOf(entries, "tags").find((row) => !tagged.has(row["id"]));
  const [template] = rowsOf(entries, "item_tags");

  assert.ok(tag !== undefined && template !== undefined, "the library holds a Tag to add");

  const extra: Row = { ...template, item_id: id, tag_id: tag["id"] };

  return CHILD_TABLES.flatMap((table) => {
    const rows = [
      ...owned(table).map((row) =>
        table === "digests" ? Object.assign({}, row, { title: ABANDONED_TITLE }) : row,
      ),
      ...(table === "item_tags" ? [extra] : []),
    ];

    return rows.length === 0 ? [] : [{ table, rows }];
  });
}

function withAbandoned(entries: Entries, id: number): Entries {
  const root = rootOf(entries);
  const sets = abandonedRows(entries, id);
  const added = sets.reduce(
    (held, { table, rows }) => withEntry(held, `${root}${againPath(1, table)}`, jsonl(rows)),
    withEntry(entries, `${root}again/1/${postTextKey(id)}`, TEXT.encode(ABANDONED_TEXT)),
  );

  return withManifest(added, (manifest) => {
    const read = ManifestSchema.parse(manifest);

    assert.ok(read.format === 2 && read.replaced.records.every(({ folder }) => folder !== 1));

    const records = sets.map(({ table, rows }) => ({
      folder: 1,
      table,
      files: 1,
      rows: rows.length,
    }));

    return {
      ...manifest,
      replaced: { ...read.replaced, records: [...read.replaced.records, ...records] },
    };
  });
}

export function replacedZips(entries: Entries, library: SavedLibrary) {
  const { highlightedId, ids } = library;
  const longId = firstLongText(library).id;
  const [plainId = 0, keptId = 0] = ids.filter((id) => ![highlightedId, longId].includes(id));
  const kept = withKeptItems(entries, KEPT_IDS);
  const [lastKept = 0, beforeLast = 0] = [KEPT_IDS.at(-1), KEPT_IDS.at(-2)].map((id) =>
    taskOf(kept, id ?? 0),
  );
  const newTask = lastKept + 1;
  const [oldTask, longTask = 0, keptTask = 0] = [highlightedId, longId, keptId].map((id) =>
    taskOf(entries, id),
  );
  const replacements: ReadonlyArray<Replacement> = [
    { id: highlightedId, attempt: 2, newTask, change: ownerless },
    { id: longId, attempt: 2, files: [[postTextKey(longId), WINNING_TEXT]] },
  ];
  const untagged = withAgainLines(
    withOpenWork(withReplaced(entries, replacements), highlightedId),
    [2, "item_tags"],
    (rows) => rows.filter((row) => row["item_id"] !== longId),
  );
  const published = withAbandoned(untagged, longId);
  const big = withOpenWork(
    withReplaced(kept, [...replacements, ...KEPT_IDS.map((id) => ({ id, attempt: 1 }))]),
    highlightedId,
  );
  const [winning = ""] = linesOf(
    entryOf(published, `${rootOf(published)}${againPath(2, "ai_tasks")}`),
  );
  const small = withRecordLines(published, "ai_tasks", (lines) => [...lines, winning]);
  const removedLinks = rowsOf(entries, "item_tags").filter((row) => row["item_id"] === longId);
  const { tables } = manifestOf(published);
  const rowsIn = (table: string) => tables[table]?.rows ?? 0;

  assert.ok(removedLinks.length > 0, "the long-text Item carries a Tag");
  const conflicting = JSON.stringify({ ...RowSchema.parse(JSON.parse(winning)), result: null });
  const twoKept = withReplaced(entries, [...replacements, { id: keptId, attempt: 1 }]);

  return {
    newTask,
    small,
    logical: {
      items: rowsIn("items"),
      digests: rowsIn("digests"),
      ai_tasks: rowsIn("ai_tasks"),
      item_tags: rowsIn("item_tags") - removedLinks.length,
    },
    big: split(big),
    refused: [
      withAgainLines(small, [2, "digests"], (rows) =>
        rows.map((row) =>
          row["item_id"] === highlightedId ? Object.assign({}, row, { item_id: plainId }) : row,
        ),
      ),
      withAgainLines(small, [2, "digests"], (rows) => {
        const copy = rows.find((row) => row["item_id"] === highlightedId);

        assert.ok(copy !== undefined, "attempt 2 holds the winning Digest of the highlighted Item");

        return rows.map((row) => (row["item_id"] === longId ? copy : row));
      }),
      withLine(small, "digests", plainId, (row) => ({ ...row, task_id: oldTask })),
      withRecordLines(small, "ai_tasks", (lines) => [...lines, winning, conflicting]),
      withRecordLines(small, "ai_tasks", (lines) => [...lines, conflicting, winning]),
      withTaskLine(twoKept, longTask, keptTask),
      withAgainLines(published, [2, "ai_tasks"], (rows) =>
        rows.map((row) => ({ ...row, item_id: DANGLING })),
      ),
      withLine(small, "ai_tasks", longTask, (row) => ({ ...row, item_id: DANGLING })),
      withMovedLine(small, "ai_tasks", longTask),
      split(withTaskLine(big, lastKept, null)),
      split(withTaskLine(big, lastKept, beforeLast)),
    ],
  };
}

export async function assertPublished(source: Instance, into: Instance, id: number) {
  const published = (instance: Instance) => [
    instance.database.rows(RowSchema, "select title, task_id from digests where item_id = ?", id),
    instance.database.rows(RowSchema, "select post_text_key from items where id = ?", id),
  ];
  const read = await into.detail(id);

  assert.deepEqual(published(into), published(source));
  assert.deepEqual(
    [
      into.database.rows(RowSchema, "select tag_id from item_tags where item_id = ?", id),
      read.digest?.tags,
    ],
    [[], []],
  );
  assert.deepEqual(await storedBytes(into, postTextKey(id)), TEXT.encode(WINNING_TEXT));
}

async function scatteredTaskChunks(instance: Instance, last: number) {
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

  const seeded = chunkStore(instance.core.files, { ...BUDGET_START.naming, part: 1 });
  const tasks = chunkList(seeded, "tasks", []);
  const ids = instance.database.rows(RowSchema, "select id from spread order by id");
  const [first] = instance.database.rows(RowSchema, "select min(item_id) - 1 as id from spread");

  await tasks.append(
    ids.flatMap(({ id }) => Array.from({ length: REPLACED_TASK_IDS }, filler(Number(id)))),
  );

  const taskChunks = tasks.flush();
  const keys = seeded.objects().map(({ key }) => key);

  await Promise.all(seeded.objects().map(({ key, bytes }) => instance.core.files.put(key, bytes)));

  return { taskChunks, keys, spread: ids.length, cursor: Number(first?.["id"]) };
}

export async function assertTaskChunkBudget(instance: Instance, clones: number): Promise<void> {
  const { taskChunks, keys, spread, cursor } = await scatteredTaskChunks(instance, clones);
  const tally = { ...NO_TALLY, replaced: { ...NO_TALLY.replaced, taskChunks } };
  const ended = await endOfSlice(instance.core, { ...BUDGET_START, cursor, tally }, 0);
  const written = new Set(ended.objects.map(({ key }) => key));
  const counts = ended.replaced.taskChunks.flatMap(({ key, count }) =>
    written.has(key) ? [count] : [],
  );
  const rows = [...counts, ...ended.published.map(() => REPLACED_TASK_IDS)];
  const units = rows.reduce((sum, count) => sum + count, rows.length * OBJECT_ROWS);

  instance.database.exec("drop table spread");
  await instance.core.files.delete(keys);
  assert.ok(
    ended.published.length > 1 && ended.published.length < spread && units <= PRIVATE_ROWS,
    JSON.stringify({ published: ended.published.length, spread, units }),
  );
}
