import assert from "node:assert/strict";

import { z } from "zod";

import {
  KEPT_PASS_IDS,
  RESTORE_RESCAN_ENTRIES,
} from "../src/core/contract/restore-check-contract.ts";
import { firstLongText } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import {
  missingTextZips,
  noTextStored,
  repairedInBoundUnits,
  watchedRepairs,
} from "./missing-text-fixtures.ts";
import {
  RowSchema,
  WINNING_TEXT,
  WINNING_TITLE,
  againPath,
  retitled,
  taskOf,
  withAgainLines,
  withKeptItems,
  withLine,
  withReplaced,
  withSplitRecords,
} from "./replaced-zip-fixtures.ts";
import type { Replacement, Row } from "./replaced-zip-fixtures.ts";
import { pastCheck, settledRestore, startedRestore } from "./restore-fixtures.ts";
import {
  entryOf,
  linesOf,
  manifestOf,
  rootOf,
  withManifest,
  withRecordLines,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const KEPT_IDS = Array.from({ length: KEPT_PASS_IDS + 8 }, (_, at) => 5000 + at);

const RESCAN_FILES = RESTORE_RESCAN_ENTRIES + 8;

const DANGLING = 999_999;

const LOGICAL_TABLES = ["items", "digests", "ai_tasks"];

const CursorSeen = z.object({
  replaced: z.object({ pass: z.number(), rescan: z.object({ file: z.number() }) }).optional(),
});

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

export function replacedZips(entries: Entries, library: SavedLibrary) {
  const { highlightedId, ids } = library;
  const longId = firstLongText(library).id;
  const [plainId = 0, keptId = 0] = ids.filter((id) => ![highlightedId, longId].includes(id));
  const kept = withKeptItems(entries, KEPT_IDS);
  const [lastKept = 0, beforeLast = 0] = [KEPT_IDS.at(-1), KEPT_IDS.at(-2)].map((id) =>
    taskOf(kept, id ?? 0),
  );
  const newTask = lastKept + 1;
  const [oldTask, longTask, keptTask] = [highlightedId, longId, keptId].map((id) =>
    taskOf(entries, id),
  );
  const replacements: ReadonlyArray<Replacement> = [
    { id: highlightedId, attempt: 2, newTask, change: ownerless },
    { id: longId, attempt: 1, files: [[postTextKey(longId), WINNING_TEXT]] },
  ];
  const small = withOpenWork(withReplaced(entries, replacements), highlightedId);
  const big = withOpenWork(
    withReplaced(kept, [...replacements, ...KEPT_IDS.map((id) => ({ id, attempt: 1 }))]),
    highlightedId,
  );
  const [winning = ""] = linesOf(entryOf(small, `${rootOf(small)}${againPath(2, "ai_tasks")}`));
  const conflicting = JSON.stringify({ ...RowSchema.parse(JSON.parse(winning)), result: null });
  const twoKept = withReplaced(entries, [...replacements, { id: keptId, attempt: 1 }]);

  return {
    newTask,
    small,
    big: split(big),
    refused: [
      withAgainLines(small, [2, "digests"], (rows) =>
        rows.map((row) => ({ ...row, item_id: longId })),
      ),
      withLine(small, "digests", plainId, (row) => ({ ...row, task_id: oldTask })),
      withRecordLines(small, "ai_tasks", (lines) => [...lines, winning, conflicting]),
      withRecordLines(small, "ai_tasks", (lines) => [...lines, conflicting, winning]),
      withTaskLine(twoKept, longTask ?? 0, keptTask ?? 0),
      withAgainLines(small, [2, "ai_tasks"], (rows) =>
        rows.map((row) => ({ ...row, item_id: DANGLING })),
      ),
      withLine(small, "ai_tasks", longTask ?? 0, (row) => ({ ...row, item_id: DANGLING })),
      split(withTaskLine(big, lastKept, null)),
      split(withTaskLine(big, lastKept, beforeLast)),
    ],
  };
}

type Settled = Awaited<ReturnType<typeof settledRestore>>;

function watchedCursors(instance: Instance) {
  instance.database.exec("create table seen_cursors (restore_id integer, cursor text)");
  instance.database.exec(
    "create trigger seen_cursor after update of cursor on restores begin insert into seen_cursors values (new.id, new.cursor); end",
  );

  return (id: number) =>
    instance.database
      .rows(
        z.object({ cursor: z.string() }),
        "select cursor from seen_cursors where restore_id = ?",
        id,
      )
      .flatMap(({ cursor }) => {
        const seen = CursorSeen.safeParse(JSON.parse(cursor));

        return seen.success && seen.data.replaced !== undefined ? [seen.data.replaced] : [];
      });
}

function restoredInTurn(into: Instance, zips: ReadonlyArray<Entries>) {
  return zips.reduce(async (before, zip) => {
    const statuses = await before;
    const id = await startedRestore(into, zipOf(zip));

    return [...statuses, { id, status: await settledRestore(into, ["done", "failed"]) }];
  }, Promise.resolve<ReadonlyArray<{ id: number; status: Settled }>>([]));
}

async function checkedThenCancelled(into: Instance, zip: Entries): Promise<number> {
  const id = await startedRestore(into, zipOf(zip));
  const past = await pastCheck(into);

  assert.ok(past.state === "running", JSON.stringify(past));
  assert.ok([202, 204].includes((await into.send("DELETE", `/api/restore/${String(id)}`)).status));
  assert.equal((await settledRestore(into, ["cancelled", "failed"])).state, "cancelled");

  return id;
}

async function restoredLogicalRows(
  source: Instance,
  into: Instance,
  entries: Entries,
  library: SavedLibrary,
) {
  const { small, big, refused, newTask } = replacedZips(entries, library);
  const cursorsOf = watchedCursors(into);
  const settled = await restoredInTurn(into, refused);
  const passed = cursorsOf(await checkedThenCancelled(into, big));
  const [missing, twice] = settled.slice(-2).map(({ id }) => cursorsOf(id));
  const [finished] = (await restoredInTurn(into, [small])).map(({ status }) => status);

  assert.deepEqual(
    settled.map(({ status }) => status.state === "failed" && status.failure),
    refused.map(() => "format"),
  );
  assert.ok([missing, twice].every((passes) => passes?.some(({ pass }) => pass === 1) === true));
  assert.ok(
    passed.some(({ pass, rescan }) => pass === 1 && rescan.file > 0 && rescan.file < RESCAN_FILES),
  );
  assert.ok(finished?.state === "done");
  assert.deepEqual(
    LOGICAL_TABLES.map((table) => finished.restored[table]),
    LOGICAL_TABLES.map((table) => manifestOf(small).tables[table]?.rows),
  );
  assert.deepEqual(
    Object.values(finished.dropped).filter((count) => count > 0),
    [],
  );
  assert.deepEqual(finished.unfinished, { kind: "recorded", items: 0 });

  const { highlightedId } = library;
  const [read, kept, long] = await Promise.all([
    into.detail(highlightedId),
    source.detail(highlightedId),
    into.detail(firstLongText(library).id),
  ]);

  assert.deepEqual(
    [read.title, read.note.body, read.highlights.items.map(({ status }) => status), long.postText],
    [WINNING_TITLE, kept.note.body, ["attached"], WINNING_TEXT],
  );
  assert.deepEqual(
    into.database.rows(
      RowSchema,
      "select digests.task_id, ai_tasks.item_id from digests join ai_tasks on ai_tasks.id = digests.task_id where digests.item_id = ?",
      highlightedId,
    ),
    [{ task_id: newTask, item_id: null }],
  );
}

export async function replacedRestored(
  source: Instance,
  entries: Entries,
  library: SavedLibrary,
): Promise<Instance> {
  const into = await Instance.start({ secretKey: SECRET_KEY });
  let restored = false;

  try {
    await into.setUp();
    await restoredLogicalRows(source, into, entries, library);
    restored = true;

    return into;
  } finally {
    if (!restored) await into.close();
  }
}

type Restore = (
  changed: Entries,
  prepare: (into: Instance) => Promise<void>,
) => Promise<Readonly<{ missingFiles: number; files: number }>>;

export async function missingTextRestored(
  entries: Entries,
  id: number,
  restore: Restore,
): Promise<void> {
  const held: Array<Instance> = [];
  const restoredInto = async (zip: Entries) => {
    await held.at(-1)?.close();
    const done = await restore(zip, (into) => {
      held.push(into);
      watchedRepairs(into);

      return Promise.resolve();
    });
    const into = held.at(-1);

    assert.ok(into !== undefined);

    return { done, into };
  };
  const [lacking, replacedLacking, longKeys] = missingTextZips(entries, id);
  const first = await restoredInto(lacking);

  assert.deepEqual([first.done.missingFiles, first.done.files], [1, 0]);
  await noTextStored(first.into, id);

  const second = await restoredInto(replacedLacking);

  assert.equal(second.done.missingFiles, 1);
  await noTextStored(second.into, id);

  const third = await restoredInto(longKeys);

  repairedInBoundUnits(third.into, third.done.missingFiles);
}
