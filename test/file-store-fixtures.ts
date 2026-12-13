import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { eq } from "drizzle-orm";

import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { items } from "../src/core/kernel/schema.ts";
import { fetchedPartWrites } from "../src/features/item/core/search.ts";
import { placePostText } from "../src/features/thread/core/post-text-files.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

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
  await db.batch([db.update(items).set(columns).where(at), ...fetchedPartWrites(db, at, text)]);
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

export function deletedOnSecondRead(t: TestContext, instance: Instance, id: number): () => number {
  const files = instance.core.files;
  const get = files.get.bind(files);
  let reads = 0;

  t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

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
