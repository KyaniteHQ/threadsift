import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import {
  downloadedZip,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import { bytesOfKey, postTextKey } from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { taskOf } from "./replaced-zip-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import {
  againLines,
  assertSameBytes,
  entriesOf,
  entryOf,
  manifestOf,
  replacedPages,
  rootOf,
  withIndexNaming,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export const MIB = 1024 * 1024;

interface StagedImage {
  readonly key: string;
  readonly bytes: Uint8Array;
}

export interface StagedImages {
  readonly itemId: number;
  readonly images: ReadonlyArray<StagedImage>;
}

export function imagesOf(itemId: number, job: number, count: number, size: number): StagedImages {
  return {
    itemId,
    images: Array.from({ length: count }, (_, at) => ({
      key: `items/${String(itemId)}/img-${String(job)}-0-${String(at + 1)}.png`,
      bytes: new Uint8Array(size).fill(job + at),
    })),
  };
}

export async function storeImages(
  instance: Instance,
  { itemId, images }: Readonly<StagedImages>,
): Promise<void> {
  await Promise.all(images.map(({ key, bytes }) => instance.core.files.put(key, bytes)));
  instance.database.exec("delete from media where item_id = ?", itemId);

  for (const [at, { key, bytes }] of images.entries()) {
    instance.database.exec(
      "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, ?, 'stored', ?, 'image/png', ?)",
      itemId,
      `https://example.com/${key}`,
      at,
      key,
      bytes.length,
    );
  }
}

export interface LaterChange {
  readonly key: string;
  readonly change: () => void;
}

export interface ChangedExport {
  readonly id: number;
  readonly zip: Uint8Array;
  readonly entries: Entries;
}

const PublishedSchema = z.object({ published: z.number().nullable() });

const publishedSoFar = (instance: Instance): number =>
  instance.database.rows(
    PublishedSchema,
    "select json_extract(tally, '$.replaced.published') as published from exports order by id desc limit 1",
  )[0]?.published ?? 0;

export async function exportChangedOnRead(
  t: TestContext,
  instance: Instance,
  staged: Readonly<StagedImages>,
  change: () => Promise<void> | void,
  later?: LaterChange,
): Promise<ChangedExport> {
  const [first] = staged.images;

  assert.ok(first !== undefined, "the Item stores an image");
  await storeImages(instance, staged);

  const files = instance.core.files;
  const get = files.get.bind(files);
  let changed = false;
  let changedLater = false;

  t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

    if (name === first.key && !changed) {
      changed = true;
      await change();
    }

    if (name === later?.key && changed && !changedLater && publishedSoFar(instance) >= 1) {
      changedLater = true;
      later.change();
    }

    return body;
  });

  const { id } = await readyExport(instance);

  t.mock.restoreAll();
  assert.ok(changed, `a slice read ${first.key}`);
  assert.equal(changedLater, later !== undefined, "the end pass read the key after it published");

  const zip = await downloadedZip(instance, id);

  return { id, zip, entries: await entriesOf(zip) };
}

function touched(instance: Instance, ids: ReadonlyArray<number>): void {
  for (const id of ids) {
    instance.database.exec("update items set fetched_at = ? where id = ?", Date.now(), id);
  }
}

export function exportRefreshedTwice(
  t: TestContext,
  instance: Instance,
  { itemId, otherId }: Readonly<{ itemId: number; otherId: number }>,
  fresh: Readonly<StagedImages>,
): Promise<ChangedExport> {
  const refreshed = async () => {
    await storeImages(instance, fresh);
    touched(instance, [itemId, otherId]);
  };
  const later = {
    key: postTextKey(itemId),
    change: () => {
      touched(instance, [otherId]);
    },
  };

  return exportChangedOnRead(t, instance, imagesOf(itemId, 900, 3, 5 * MIB), refreshed, later);
}

export function exportRetitled(
  t: TestContext,
  instance: Instance,
  itemId: number,
): Promise<ChangedExport> {
  return exportChangedOnRead(t, instance, imagesOf(itemId, 902, 3, 5 * MIB), () => {
    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, provider, model, attempts, deadline, state, result, item_id) select kind, inputs, input_revision, executor, provider, model, attempts, deadline, state, result, item_id from ai_tasks where id = (select task_id from digests where item_id = ?)",
      itemId,
    );
    instance.database.exec(
      "update digests set title = 'A new title', task_id = (select max(id) from ai_tasks), created_at = ? where item_id = ?",
      Date.now(),
      itemId,
    );
  });
}

const ChangedAfterSchema = z.object({ changedAfter: z.number().nullable() });

const changedAfterOf = (instance: Instance, id: number): number | null =>
  instance.database.rows(
    ChangedAfterSchema,
    "select json_extract(tally, '$.replaced.changedAfter') as changedAfter from exports where id = ?",
    id,
  )[0]?.changedAfter ?? null;

function replacedOf(entries: Entries, itemId: number) {
  return {
    entry: replacedPages(entries).index.find(([id]) => id === itemId),
    tasks: replacedPages(entries).tasks.filter(([, id]) => id === itemId),
    winningTasks: againLines(entries, "ai_tasks").length,
  };
}

const FileKeySchema = z.looseObject({ file_key: z.unknown() });

type Settled = Awaited<ReturnType<typeof settledRestore<"done" | "failed">>>;

async function restoredCopy(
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

export async function assertKeptReplacement(
  instance: Instance,
  { id, entries }: Readonly<ChangedExport>,
  { itemId, otherId, fresh }: Readonly<{ itemId: number; otherId: number; fresh: StagedImages }>,
): Promise<void> {
  const task = taskOf(entries, itemId);
  const keys = fresh.images.map(({ key }) => key);

  for (const { key, bytes } of fresh.images) {
    assertSameBytes(entryOf(entries, `${rootOf(entries)}again/1/${key}`), bytes, key);
  }
  assert.equal(manifestOf(entries).format, 2);
  assert.deepEqual(replacedOf(entries, itemId), {
    entry: [itemId, 1, task, task],
    tasks: [[task, itemId, 2]],
    winningTasks: 0,
  });
  assert.deepEqual(
    againLines(entries, "media").map((line) => FileKeySchema.parse(JSON.parse(line)).file_key),
    keys,
  );
  assert.equal(changedAfterOf(instance, id), 1);
  await restoredCopy(entries, async (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.equal(into.database.rowCount("ai_tasks", "id = ?", task), 1);
    const stored = await Promise.all(keys.map((key) => bytesOfKey(into, key)));

    fresh.images.forEach(({ key, bytes }, at) => {
      assertSameBytes(stored[at] ?? new Uint8Array(), bytes, key);
    });
  });
  await restoredCopy(withIndexNaming(entries, itemId, otherId), (_, status) => {
    assert.deepEqual(
      [status.state, status.state === "failed" && status.failure],
      ["failed", "format"],
    );
  });
}

export async function assertSupersededTask(entries: Entries, itemId: number): Promise<void> {
  const tOld = taskOf(entries, itemId);
  const { entry, tasks, winningTasks } = replacedOf(entries, itemId);
  const tNew = entry?.[3] ?? 0;

  assert.equal(notesOf(entries, itemId, "again/1/").length, 1);
  assert.ok(tNew > tOld && tOld > 0, `${String(tOld)} then ${String(tNew)}`);
  assert.deepEqual(tasks, [
    [tOld, itemId, 0],
    [tNew, itemId, 1],
  ]);
  assert.equal(winningTasks, 1);
  const withoutImages = new Map([...entries].filter(([name]) => !name.endsWith(".png")));

  await restoredCopy(withoutImages, (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.deepEqual(
      [tOld, tNew].map((task) => into.database.rowCount("ai_tasks", "id = ?", task)),
      [0, 1],
    );
  });
}

export function notesOf(entries: Entries, itemId: number, folder = ""): ReadonlyArray<string> {
  const note = new RegExp(`^[^/]+/${folder}items/${String(itemId)}/note-[^/]+\\.md$`, "u");

  return [...entries.keys()].filter((name) => note.test(name));
}

export async function instanceWithLongText() {
  const instance = await Instance.start();

  await instance.setUp();

  const library = await savedLibrary(instance, { inlineText: 1, fileText: 1 });
  const { id } = firstLongText(library);
  const otherId = library.ids.find((saved) => saved !== id);

  assert.ok(otherId !== undefined, "the library holds a second Item");

  return { instance, itemId: id, otherId };
}
