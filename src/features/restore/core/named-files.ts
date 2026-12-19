import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { ITEM_FILES_ROOT } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, media } from "../../../core/kernel/schema.ts";

export const NAMED_FILES = sql`(select ${media.fileKey} as key, ${media.itemId} as owner from ${media} where ${media.fileKey} is not null union select ${items.postTextKey}, ${items.id} from ${items} where ${items.postTextKey} is not null)`;

const FOLDER = sql.raw(`'${ITEM_FILES_ROOT}'`);

export const EMBEDDED_JOB_ID = sql`(select coalesce(max(cast(substr(n, instr(n, '-') + 1) as integer)), 0) from (select substr(named.key, length(${FOLDER} || named.owner || '/') + 1) as n from ${NAMED_FILES} as named where named.key like ${sql.raw(`'${ITEM_FILES_ROOT}%'`)}))`;

export interface Named {
  readonly owner: number;
  readonly key: string;
}

const pairOf = ({ owner, key }: Readonly<Named>) => [owner, key] as const;

export function repairBytes(named: Readonly<Named>): number {
  return utf8Length(JSON.stringify(pairOf(named))) + 1;
}

export function repairedMissing(db: Database, missing: ReadonlyArray<Readonly<Named>>) {
  const pairs = JSON.stringify(missing.map((named) => pairOf(named)));
  const named = (itemId: Readonly<SQLWrapper>, key: Readonly<SQLWrapper>) =>
    sql`(${itemId}, ${key}) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(${pairs}))`;

  return missing.length === 0
    ? []
    : [
        db
          .update(items)
          .set({ postTextKey: null, articleWords: null })
          .where(named(items.id, items.postTextKey)),
        db
          .update(media)
          .set({
            outcome: "failed",
            reason: "file-missing",
            fileKey: null,
            contentType: null,
            size: null,
          })
          .where(and(eq(media.role, "author-picture"), named(media.itemId, media.fileKey))),
      ];
}
