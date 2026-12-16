import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { eq, sql } from "drizzle-orm";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { items } from "../src/core/kernel/schema.ts";
import { fetchedPartWrites } from "../src/features/item/core/search.ts";
import { placePostText } from "../src/features/thread/core/post-text-files.ts";
import type { SliceEntry } from "./export-restore-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export { pastedAtId } from "./library-fixtures.ts";

export const postTextKey = (id: number): string => `items/${String(id)}/post-1-1.md`;

export async function storedBytes(instance: Instance, key: string): Promise<Uint8Array | null> {
  const body = await instance.core.files.get(key);

  return body === null ? null : new Uint8Array(await new Response(body).arrayBuffer());
}

export async function bytesOfKey(instance: Instance, key: string): Promise<Uint8Array> {
  const bytes = await storedBytes(instance, key);

  assert.ok(bytes !== null, `${key} is stored`);

  return bytes;
}

export function itemTextAt(instance: Instance, id: number, key: string): void {
  instance.database.exec(
    "update items set post_text = null, post_text_key = ? where id = ?",
    key,
    id,
  );
}

export async function movedToFile(instance: Instance, id: number, text: string): Promise<void> {
  const { columns } = await placePostText(
    instance.core,
    { itemId: id, attemptKey: postTextKey(id) },
    text,
  );
  const key = columns?.postTextKey;

  assert.ok(columns !== null && key !== null && key !== undefined, "the text is placed in a file");
  const { db } = instance.core;
  const at = eq(items.id, id);
  const parts = fetchedPartWrites(db, at, { postText: text });
  await db.batch([db.update(items).set(columns).where(at), ...parts]);
}

export const storedItemKeys = (instance: Instance): Promise<ReadonlyArray<string>> =>
  listedKeys(instance.core.files, "items/");

export const exportKeys = (instance: Instance, id: number): Promise<ReadonlyArray<string>> =>
  listedKeys(instance.core.files, exportFilesPrefix(id));

export const strayExportObject = (instance: Instance, id: number): Promise<void> =>
  instance.core.files.put(`${exportFilesPrefix(id)}part-9-9`, new Uint8Array(1));

export async function savedFileItem(instance: Instance): Promise<number> {
  const id = await paste(instance, "item-extra", { title: "Title of item-extra" });

  await movedToFile(instance, id, "x".repeat(INLINE_TEXT_BYTES + 1));

  return id;
}

export function touched(instance: Instance, ids: ReadonlyArray<number>): void {
  instance.database.exec(
    "update items set fetched_at = ? where id in (select value from json_each(?))",
    Date.now(),
    JSON.stringify(ids),
  );
}

export const AHEAD_MS = 3_600_000;

export function ahead(instance: Instance, ids: ReadonlyArray<number>, ms = AHEAD_MS): void {
  for (const id of ids) {
    instance.database.exec("update items set fetched_at = fetched_at + ? where id = ?", ms, id);
  }
}

export function fetchedAnHourAhead(instance: Instance): () => void {
  instance.database.exec("create table fetched_before as select id, fetched_at from items");
  instance.database.exec("update items set fetched_at = ?", Date.now() + HOUR_MS);

  return () => {
    instance.database.exec(
      "update items set fetched_at = (select fetched_at from fetched_before where fetched_before.id = items.id)",
    );
    instance.database.exec("drop table fetched_before");
  };
}

export function deletedOnSecondRead(
  t: TestContext,
  instance: Instance,
  id: number,
  alsoOnRead: (name: string) => Promise<void> = async () => {},
): () => number {
  const files = instance.core.files;
  const get = files.get.bind(files);
  let reads = 0;

  t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

    await alsoOnRead(name);

    if (name === postTextKey(id)) {
      reads += 1;

      if (reads === 2) {
        assert.equal((await instance.send("DELETE", `/api/items/${String(id)}`)).status, 204);
      }
    }

    return body;
  });

  return () => reads;
}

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

export async function aheadAtRead(
  t: TestContext,
  instance: Instance,
  staged: Readonly<StagedImages>,
  read: number,
): Promise<() => Promise<void>> {
  const get = instance.core.files.get.bind(instance.core.files);
  let reads = 0;
  const mocked = t.mock.method(instance.core.files, "get", (key: string) => {
    reads += staged.images.some((image) => image.key === key) ? 1 : 0;
    if (reads === read) {
      ahead(instance, [staged.itemId], 1);
      mocked.mock.restore();
    }

    return get(key);
  });

  await storeImages(instance, staged);

  return () => storeImages(instance, { ...staged, images: [] });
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

async function lastItemId(instance: Instance): Promise<number> {
  const [last] = await instance.core.db.select({ id: sql<number>`max(${items.id})` }).from(items);

  return last?.id ?? 0;
}

export async function clonedItems(instance: Instance, sourceId: number, count: number) {
  const last = await lastItemId(instance);
  const first = "(select min(id) from items where id > ?) + rowid - 1";
  const steps: ReadonlyArray<readonly [string, ...ReadonlyArray<number>]> = [
    [
      "create table item_clones as with recursive clone(n) as (select 1 union all select n + 1 from clone where n < ?) select items.* from items, clone where items.id = ? order by n",
      count,
      sourceId,
    ],
    [
      "update item_clones set id = null, normalized_url = normalized_url || '#clone-' || rowid, original_url = original_url || '#clone-' || rowid",
    ],
    ["insert into items select * from item_clones order by rowid"],
    [
      "create table task_clones as select ai_tasks.* from ai_tasks, item_clones where ai_tasks.id = (select task_id from digests where item_id = ?) order by item_clones.rowid",
      sourceId,
    ],
    [`update task_clones set id = null, item_id = ${first}`, last],
    ["insert into ai_tasks select * from task_clones order by rowid desc"],
    [
      "create table digest_clones as select digests.* from digests, item_clones where digests.item_id = ? order by item_clones.rowid",
      sourceId,
    ],
    [`update digest_clones set item_id = ${first}`, last],
    [
      "update digest_clones set task_id = (select id from ai_tasks where ai_tasks.item_id = digest_clones.item_id)",
    ],
    ["insert into digests select * from digest_clones order by rowid"],
    ["drop table item_clones"],
    ["drop table task_clones"],
    ["drop table digest_clones"],
  ];

  for (const [statement, ...params] of steps) instance.database.exec(statement, ...params);

  const padded = await lastItemId(instance);

  await movedToFile(instance, padded, "x".repeat(INLINE_TEXT_BYTES + 1));

  return padded;
}

export function paddedCloneTasks(instance: Instance, padded: number, count: number): void {
  instance.database.exec(
    "update ai_tasks set model = replace(hex(zeroblob(2250)), '0', 'm') where item_id > ? and item_id <= ?",
    padded - count,
    padded,
  );
}

export async function removedClones(instance: Instance, padded: number, count: number) {
  instance.database.exec("delete from items where id > ? and id <= ?", padded - count, padded);
  await instance.core.files.delete([postTextKey(padded)]);
}

export function grownOnFirstTaskRead(instance: Instance, id: number, bytes: number) {
  let grown = false;

  return async (name: string) => {
    if (grown || !name.includes("/tasks-")) return;

    grown = true;
    await instance.core.files.put(postTextKey(id), new TextEncoder().encode("x".repeat(bytes)));
  };
}

const SPARE_BYTES = 64;

export function grownToSplitTaskPages(
  slices: ReadonlyArray<ReadonlyArray<SliceEntry>>,
  padded: number,
  cap: number,
): number {
  const taskPage = /\/again\/tasks\.\d+\.json$/u;
  const slice = slices.find((entries) => entries.some(({ name }) => taskPage.test(name)));
  const text = slice?.find(({ name }) => name.endsWith(`/again/1/${postTextKey(padded)}`));
  const [first] = slice?.filter(({ name }) => taskPage.test(name)) ?? [];

  assert.ok(
    slice !== undefined && text !== undefined && first !== undefined,
    "one slice writes the padded post text and the first task page",
  );

  const others = slice
    .filter(({ name }) => !taskPage.test(name))
    .reduce((total, { size }) => total + size, 0);
  const holdingText = slice.filter(({ name }) =>
    name.includes(`/again/1/items/${String(padded)}/`),
  ).length;

  return text.size + Math.floor((cap - others - first.size - SPARE_BYTES) / holdingText);
}

export function notesOf(entries: Entries, itemId: number, folder = ""): ReadonlyArray<string> {
  const note = new RegExp(`^[^/]+/${folder}items/${String(itemId)}/note-[^/]+\\.md$`, "u");

  return [...entries.keys()].filter((name) => note.test(name));
}
