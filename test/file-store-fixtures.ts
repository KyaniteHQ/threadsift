import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { items } from "../src/core/kernel/schema.ts";
import { fetchedPartWrites } from "../src/features/item/core/search.ts";
import { placePostText } from "../src/features/thread/core/post-text-files.ts";
import type { Instance } from "./instance.ts";
import { readLocation } from "./restore-file-location.ts";
import type { Entries } from "./zip-fixtures.ts";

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

export async function restoredBytes(instance: Instance, key: string) {
  const location = await readLocation(instance.core.db, key);
  assert.ok(location !== null && location.startsWith("objects/"));
  return bytesOfKey(instance, location);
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

export function notesOf(entries: Entries, itemId: number, folder = ""): ReadonlyArray<string> {
  const note = new RegExp(`^[^/]+/${folder}items/${String(itemId)}/note-[^/]+\\.md$`, "u");

  return [...entries.keys()].filter((name) => note.test(name));
}
