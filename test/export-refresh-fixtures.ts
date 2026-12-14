import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import {
  downloadedZip,
  exportPieces,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import {
  MIB,
  bytesOfKey,
  imagesOf,
  notesOf,
  pastedAtId,
  postTextKey,
  savedFileItem,
  storeImages,
  touched,
} from "./file-store-fixtures.ts";
import type { StagedImages } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { assertChangedAfterEmptyListing, loggedRefusals, refusedOnMisses } from "./job-fixtures.ts";
import { refusedOnFileKey, refusedOnSharedTask, refusedOnTaskId } from "./replaced-refusal-zips.ts";
import {
  publishedSoFar,
  refusedOnGuard,
  replacedOf,
  restoredCopy,
} from "./replaced-restore-fixtures.ts";
import { taskOf } from "./replaced-zip-fixtures.ts";
import {
  againLines,
  assertSameBytes,
  entriesOf,
  entryOf,
  manifestOf,
  rootOf,
  withIndexNaming,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export interface LaterChange {
  readonly key: string;
  readonly change: () => void;
}

export interface ChangedExport {
  readonly id: number;
  readonly zip: Uint8Array;
  readonly entries: Entries;
  readonly status: Awaited<ReturnType<typeof readyExport>>["status"];
}

export async function exportChangedOnRead(
  t: TestContext,
  instance: Instance,
  staged: Readonly<StagedImages>,
  change: () => Promise<void> | void,
  { later, onPut }: Readonly<{ later?: LaterChange; onPut?: (key: string) => void }> = {},
): Promise<ChangedExport> {
  const [first] = staged.images;

  assert.ok(first !== undefined, "the Item stores an image");
  await storeImages(instance, staged);

  const files = instance.core.files;
  const get = files.get.bind(files);
  const put = files.put.bind(files);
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
  t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    onPut?.(key);
    await put(key, bytes);
  });

  const { id, status } = await readyExport(instance);

  t.mock.restoreAll();
  assert.ok(changed, `a slice read ${first.key}`);
  assert.equal(changedLater, later !== undefined, "the end pass read the key after it published");

  const zip = await downloadedZip(instance, id);

  return { id, zip, status, entries: await entriesOf(zip) };
}

const PIECE = /\/(?:part|dir|tail)-(?:\d+-)?(\d+)$/u;

export interface RebuiltExport extends ChangedExport {
  readonly laterId: number;
  readonly missed: ReadonlyArray<string>;
}

export async function exportRefreshedTwice(
  t: TestContext,
  instance: Instance,
  { itemId, otherId }: Readonly<{ itemId: number; otherId: number }>,
  fresh: Readonly<StagedImages>,
): Promise<RebuiltExport> {
  const laterId = await savedFileItem(instance);
  const pieces: Array<string> = [];
  let missedGeneration: string | null = null;
  const [zero] = fresh.images;
  const refreshed = async () => {
    await storeImages(instance, fresh);
    instance.database.exec("update media set id = 0 where file_key = ?", zero?.key ?? "");
    touched(instance, [itemId, otherId, laterId]);
  };
  const later = {
    key: postTextKey(itemId),
    change: () => {
      touched(instance, [otherId]);
    },
  };
  const onPut = (key: string) => {
    const generation = PIECE.exec(key)?.[1];

    if (generation === undefined) return;

    pieces.push(key);

    if (missedGeneration === null && key.includes("/tail-")) {
      missedGeneration = generation;
      touched(instance, [laterId]);
    }
  };
  const staged = imagesOf(itemId, 900, 3, 5 * MIB);
  instance.database.exec("insert into tags (id, key, name) values (0, 'tag-zero', 'Tag zero')");
  await pastedAtId(instance, "item-zero", 0);
  const exported = await exportChangedOnRead(t, instance, staged, refreshed, { later, onPut });
  const missed = pieces.filter((key) => PIECE.exec(key)?.[1] === missedGeneration);

  return { ...exported, laterId, missed };
}

export async function assertUntouchedByLateRunner(
  instance: Instance,
  { id, zip, entries, laterId, missed }: Readonly<RebuiltExport>,
): Promise<void> {
  const committed = Object.values(await exportPieces(instance, id)).flat();

  assert.ok(replacedOf(entries, laterId).entry !== undefined, "the Item the guard missed is in");
  assert.equal(missed.length, 3, "the missed slice put a part, a directory and a tail");
  assert.ok(
    missed.every((key) => !committed.includes(key)),
    JSON.stringify({ missed, committed }),
  );
  await Promise.all(missed.map((key) => instance.core.files.put(key, new Uint8Array(1))));
  assertSameBytes(await downloadedZip(instance, id), zip, "the zip after a late runner wrote");
  await instance.core.files.delete(missed);
  assertSameBytes(await downloadedZip(instance, id), zip, "the zip after a late runner deleted");
}

export function exportRetitled(
  t: TestContext,
  instance: Instance,
  itemId: number,
): Promise<ChangedExport> {
  instance.database.exec(
    "update items set pending_digest = (select digest from digests where item_id = id) where id = ?",
    itemId,
  );

  return exportChangedOnRead(t, instance, imagesOf(itemId, 902, 3, 5 * MIB), () => {
    instance.database.exec("update items set pending_digest = null where id = ?", itemId);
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

const FileKeySchema = z.looseObject({ file_key: z.unknown() });

export async function assertKeptReplacement(
  instance: Instance,
  { entries, status: ready }: Readonly<ChangedExport>,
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
  assert.equal(ready.state === "ready" && ready.changedAfter, 2);
  await assertChangedAfterEmptyListing(instance, otherId);
  await restoredCopy(entries, async (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.equal(into.database.rowCount("ai_tasks", "id = ?", task), 1);
    assert.equal(into.database.rowCount("media", "id = 0 and file_key = ?", keys[0] ?? ""), 1);
    assert.equal(into.database.rowCount("tags", "id = 0"), 1);
    assert.equal(into.database.rowCount("digests", "item_id = 0"), 1);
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

export async function assertSupersededTask(changed: ChangedExport, itemId: number): Promise<void> {
  const { entries, status: ready } = changed;
  const tOld = taskOf(entries, itemId);
  const { entry, tasks, winningTasks } = replacedOf(entries, itemId);
  const tNew = entry?.[3] ?? 0;

  assert.equal(notesOf(entries, itemId, "again/1/").length, 1);
  assert.ok(tNew > tOld && tOld > 0, `${String(tOld)} then ${String(tNew)}`);
  assert.deepEqual(tasks, [
    [tOld, itemId, 0],
    [tNew, itemId, 1],
  ]);
  assert.deepEqual([winningTasks, ready], [1, { ...ready, pendingDigests: false }]);
  const withoutImages = new Map([...entries].filter(([name]) => !name.endsWith(".png")));

  await restoredCopy(withoutImages, (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.deepEqual(
      [tOld, tNew].map((task) => into.database.rowCount("ai_tasks", "id = ?", task)),
      [0, 1],
    );
    assert.equal(into.database.rowCount("items", "id = ? and pending_digest is null", itemId), 1);
  });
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

export async function assertRefusedReplacements(
  t: TestContext,
  instance: Instance,
  ids: Readonly<{ itemId: number; otherId: number }>,
): Promise<void> {
  const refusals = loggedRefusals(t);

  instance.database.exec("delete from media where item_id = ?", ids.itemId);
  await refusedOnFileKey(instance, refusals, ids);
  await refusedOnGuard(instance, refusals, ids);
  await refusedOnMisses(t, instance, refusals, ids);
  await refusedOnSharedTask(t, instance, refusals, ids);
  await refusedOnTaskId(instance, refusals, ids);
}
