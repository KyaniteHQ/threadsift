import { sql } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import type { Instance } from "./instance.ts";
import { digestOf } from "./x-intake-bodies.ts";

export const WITHDRAWN_DIGEST = digestOf();

const BYTES = new TextEncoder();

export const libraryHeld = (db: Database) =>
  db.batch([
    db.run(
      sql`insert into restores (id, state, part_manifest, bytes, parts, created_at, updated_at) values (1, 'uploading', '{}', 1, 1, 1, 1)`,
    ),
    db.run(sql`update restores set state = 'running', phase = 'check' where id = 1`),
  ]);

export const RELEASE_LIBRARY = "delete from restores where id = 1";

function filesOf(instance: Instance, itemId: number) {
  const folder = `items/${String(itemId)}/`;

  return {
    text: `${folder}post-1-1.md`,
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

const Names = z.object({ name: z.string() });
const Rows = z.record(z.string(), z.unknown());

export function itemRows({ database: { rows } }: Instance, itemId: number) {
  const tables = rows(
    Names,
    "select m.name from sqlite_master m join pragma_table_info(m.name) c on c.name = 'item_id' where m.type = 'table' order by m.name",
  );

  return {
    items: rows(Rows, "select * from items where id = ?", itemId),
    ...Object.fromEntries(
      tables.map(({ name }) => [
        name,
        rows(Rows, `select * from ${name} where item_id = ? order by rowid`, itemId),
      ]),
    ),
  };
}
