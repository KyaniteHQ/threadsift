import type { Instance } from "./instance.ts";
import { digestOf } from "./x-intake-bodies.ts";

export const WITHDRAWN_DIGEST = digestOf();

const BYTES = new TextEncoder();

export const HOLD_LIBRARY =
  "insert into restores (id, state, phase, restored, bytes, parts, part_bytes, created_at, updated_at) values (1, 'running', 'tables', '{}', 1, 1, 1, 1, 1)";

export const RELEASE_LIBRARY = "delete from restores where id = 1";

function filesOf(instance: Instance, itemId: number) {
  const folder = `items/${String(itemId)}/`;

  return {
    text: `${folder}post-1-1.md`,
    published: `${folder}post-2-1.md`,
    images: [`${folder}img-1-1-0.png`, `${folder}img-1-1-1.png`] as const,
    late: `${folder}post-9-1.md`,
    named: (key: string) =>
      instance.database.count(
        "select count(*) as n from items where id = ? and post_text_key = ?",
        itemId,
        key,
      ) === 1,
    nameImage: (key: string, position: number) => {
      instance.database.exec(
        "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, ?, 'stored', ?, 'image/png', 1)",
        itemId,
        `https://example.com/withdrawn-${String(position)}.png`,
        position,
        key,
      );
    },
    nameText: (key: string) => {
      instance.database.exec(
        "update items set post_text = null, post_text_key = ? where id = ?",
        key,
        itemId,
      );
    },
  };
}

export async function filedXItem(instance: Instance, itemId: number): Promise<number> {
  const keys = filesOf(instance, itemId);

  await instance.core.files.put(keys.text, BYTES.encode(keys.text));
  keys.nameText(keys.text);
  instance.database.exec("update items set title = 'Saved', author = 'saver' where id = ?", itemId);

  return itemId;
}
