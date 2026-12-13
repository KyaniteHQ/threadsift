import assert from "node:assert/strict";

import { z } from "zod";

import { utf8Length } from "../src/core/contract/encoding.ts";
import {
  MISSING_FILES,
  RESTORE_BIND_BYTES,
  RESTORE_FILE_ENTRIES,
} from "../src/core/contract/restore-contract.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { RowSchema, withItemCopies, withReplaced } from "./replaced-zip-fixtures.ts";
import { rootOf, withoutEntry } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const LONG_KEY_IDS = Array.from({ length: RESTORE_FILE_ENTRIES }, (_, at) => 9000 + at);

const longKey = (id: number) => `items/${String(id)}/post-1-${"7".repeat(2100)}.md`;

const PAIR_BYTES = utf8Length(JSON.stringify([9999, longKey(9999)])) + 1;

const DroppedSchema = z.object({ dropped: z.string() });

export const missingTextZips = (entries: Entries, id: number) =>
  [
    withoutEntry(entries, `${rootOf(entries)}${postTextKey(id)}`),
    withReplaced(entries, [{ id, attempt: 1 }]),
    withItemCopies(entries, LONG_KEY_IDS, (copy) => ({
      post_text: null,
      post_text_key: longKey(copy),
    })),
  ] as const;

export async function noTextStored(instance: Instance, id: number): Promise<void> {
  const columns = instance.database.rows(
    RowSchema,
    "select post_text_key, article_words from items where id = ?",
    id,
  );

  assert.deepEqual(
    [columns, (await instance.detail(id)).postText],
    [[{ post_text_key: null, article_words: null }], null],
  );
}

export function watchedRepairs(instance: Instance): void {
  instance.database.exec("create table seen_dropped (dropped text)");
  instance.database.exec(
    "create trigger seen_drop after update of cursor on restores begin insert into seen_dropped values (new.dropped); end",
  );
}

export function repairedInBoundUnits(instance: Instance, missingFiles: number): void {
  const counts = instance.database
    .rows(DroppedSchema, "select dropped from seen_dropped order by rowid")
    .map(({ dropped }) => Number(RowSchema.parse(JSON.parse(dropped))[MISSING_FILES] ?? 0));
  const steps = counts.map((count, at) => count - (counts[at - 1] ?? 0));

  assert.deepEqual(
    [
      missingFiles,
      Math.max(...steps) * PAIR_BYTES + 1 <= RESTORE_BIND_BYTES,
      instance.database.rowCount("items", "post_text_key is not null and id >= 9000"),
    ],
    [LONG_KEY_IDS.length, true, 0],
  );
}
