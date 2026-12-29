import { z } from "zod";

import { ITEM_IMAGES_MAX } from "../src/core/contract/image-rules.ts";
import { XThreadSchema } from "../src/core/contract/x-wire.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import type { Instance } from "./instance.ts";
import { digestOf } from "./x-intake-bodies.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { thread, withQuote } from "./x-thread-fixtures.ts";
import { allJudged, storedForVerification } from "./x-verify-stored-fixtures.ts";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const PNG = Uint8Array.fromBase64(PNG_BASE64);

const withName = <Post extends Readonly<{ author: string }>>(post: Post) => ({
  ...post,
  displayName: `Name of ${post.author}`,
});

export async function namedItem(
  instance: Instance,
  statusId: string,
  value: XThreadValue,
  digested = false,
): Promise<number> {
  const [found] = instance.database.rows(
    z.object({ id: z.number() }),
    "select id from items where normalized_url = ?",
    `https://x.com/i/status/${statusId}`,
  );
  const itemId = found?.id ?? insertedXItem(instance, statusId);
  const named = {
    ...value,
    post: { ...withName(value.post), quoted: value.post.quoted.map(withName) },
    replies: value.replies.map(withName),
  };

  await storedForVerification(instance, itemId, statusId, named, {
    judged: allJudged(value),
    digest: digested ? JSON.stringify(digestOf()) : null,
  });
  await instance.settledItem(itemId);

  return itemId;
}

export async function pictured(instance: Instance, itemId: number, handle: string) {
  const taken = instance.database.rowCount("media", "item_id = ?", itemId);
  const key = `items/${String(itemId)}/img-1-1-${String(ITEM_IMAGES_MAX + taken)}.png`;

  await instance.core.files.put(key, PNG);
  instance.database.exec(
    "insert into media (item_id, role, source_url, position, outcome, file_key, content_type, size, alt) values (?, 'author-picture', ?, ?, 'stored', ?, 'image/png', ?, '')",
    itemId,
    `https://pbs.twimg.com/profile_images/${handle}/face_normal.png`,
    ITEM_IMAGES_MAX + taken,
    key,
    PNG.length,
  );
  instance.database.exec(
    "update x_authors set picture_media_id = (select id from media where file_key = ?) where item_id = ? and handle = ?",
    key,
    itemId,
    handle,
  );

  return key;
}

export async function storedPhoto(instance: Instance, itemId: number, key: string): Promise<void> {
  await instance.core.files.put(key, new TextEncoder().encode("photo"));
  instance.database.exec(
    "insert into media (item_id, source_url, position, outcome, file_key, content_type, size, role, alt) values (?, 'https://pbs.twimg.com/media/quoted.png', 0, 'stored', ?, 'image/png', 5, 'photo', '')",
    itemId,
    key,
  );
}

export async function picturesOf(instance: Instance, itemId: number) {
  const rows = instance.database.rows(
    z.object({ handle: z.string(), key: z.string().nullable(), outcome: z.string().nullable() }),
    "select handle, file_key as key, outcome from x_authors left join media on media.id = picture_media_id where x_authors.item_id = ? order by handle",
    itemId,
  );
  const { keys } = await instance.core.files.list(`items/${String(itemId)}/`, null, 100);
  const attribution = (await instance.detail(itemId)).xAttribution ?? {};

  return {
    rows: rows.map(({ handle, key, outcome }) => [handle, key, outcome]),
    files: keys.toSorted(),
    routes: Object.entries(attribution).flatMap(([handle, { picture }]) =>
      picture === null ? [] : [handle],
    ),
    mediaRows: instance.database.rowCount("media", "item_id = ?", itemId),
  };
}

export function quoting(statusId: string, quoted: string, text = "The quoted words.") {
  return XThreadSchema.parse(withQuote(thread([], { id: statusId }), quoted, text, null));
}
