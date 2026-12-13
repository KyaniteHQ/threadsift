import assert from "node:assert/strict";

import { z } from "zod";

import {
  downloadedManifest,
  downloadedZip,
  firstLongText,
  readyExport,
} from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { AHEAD_MS, ahead, refusedExport } from "./job-fixtures.ts";
import type { Pair, Refusals } from "./job-fixtures.ts";
import {
  missingTextZips,
  noTextStored,
  repairedInBoundUnits,
  watchedRepairs,
} from "./missing-text-fixtures.ts";
import { RowSchema, WINNING_TEXT, WINNING_TITLE } from "./replaced-zip-fixtures.ts";
import { RESCAN_FILES, assertPublished, replacedZips } from "./replaced-zip-sets.ts";
import { pastCheck, settledRestore, startedRestore } from "./restore-fixtures.ts";
import { againLines, entriesOf, replacedPages, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const AGAIN_ITEMS = /\/again\/records\/items\.\d+\.jsonl$/u;

const CursorSeen = z.object({
  replaced: z.object({ pass: z.number(), rescan: z.object({ file: z.number() }) }).optional(),
});

type Settled = Awaited<ReturnType<typeof settledRestore>>;

const PublishedSchema = z.object({ published: z.number().nullable() });

export const publishedSoFar = (instance: Instance): number =>
  instance.database.rows(
    PublishedSchema,
    "select json_extract(tally, '$.replaced.published') as published from exports order by id desc limit 1",
  )[0]?.published ?? 0;

const ChangedAfterSchema = z.object({ changedAfter: z.number().nullable() });

export const changedAfterOf = (instance: Instance, id: number): number | null =>
  instance.database.rows(
    ChangedAfterSchema,
    "select json_extract(tally, '$.replaced.changedAfter') as changedAfter from exports where id = ?",
    id,
  )[0]?.changedAfter ?? null;

export function replacedOf(entries: Entries, itemId: number) {
  return {
    entry: replacedPages(entries).index.find(([id]) => id === itemId),
    tasks: replacedPages(entries).tasks.filter(([, id]) => id === itemId),
    winningTasks: againLines(entries, "ai_tasks").length,
  };
}

export async function restoredCopy(
  entries: Entries,
  check: (into: Instance, status: Settled) => Promise<void> | void,
): Promise<void> {
  const into = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await into.setUp();
    await startedRestore(into, zipOf(entries));
    await check(into, await settledRestore(into, ["done", "failed"]));
  } finally {
    await into.close();
  }
}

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
  const { small, big, refused, newTask, logical } = replacedZips(entries, library);
  const cursorsOf = watchedCursors(into);
  const settled = await restoredInTurn(into, refused);
  const passed = cursorsOf(await checkedThenCancelled(into, big));
  const [missing, twice] = settled.slice(-2).map(({ id }) => cursorsOf(id));
  const empty = await into.itemTotal();
  const [finished] = (await restoredInTurn(into, [small])).map(({ status }) => status);

  assert.deepEqual(
    settled.map(({ status }) => status.state === "failed" && status.failure),
    refused.map(() => "format"),
  );
  assert.equal(empty, 0);
  assert.ok([missing, twice].every((passes) => passes?.some(({ pass }) => pass === 1) === true));
  assert.ok(
    passed.some(({ pass, rescan }) => pass === 1 && rescan.file > 0 && rescan.file < RESCAN_FILES),
  );
  assert.ok(finished?.state === "done");
  assert.deepEqual(
    Object.fromEntries(Object.keys(logical).map((table) => [table, finished.restored[table]])),
    logical,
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
  await assertPublished(source, into, firstLongText(library).id);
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
