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
import type { SettledStatus } from "./restore-fixtures.ts";
import { recordLines, rootOf, withRecordLines, withoutEntry } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.looseObject({});

const LONG_KEY_IDS = Array.from({ length: RESTORE_FILE_ENTRIES }, (_, at) => 9000 + at);

const longKey = (id: number) => `items/${String(id)}/post-1-${"7".repeat(2100)}.md`;

const PAIR_BYTES = utf8Length(JSON.stringify([9999, longKey(9999)])) + 1;

const DroppedSchema = z.object({ dropped: z.string() });

const url = (id: number) => `https://example.com/${String(id)}`;

function withLongKeyItems(entries: Entries): Entries {
  const item = RowSchema.parse(JSON.parse(recordLines(entries, "items")[0] ?? "{}"));

  return withRecordLines(entries, "items", (lines) => [
    ...lines,
    ...LONG_KEY_IDS.map((id) =>
      JSON.stringify({
        ...item,
        post_text: null,
        post_text_key: longKey(id),
        id,
        normalized_url: url(id),
        original_url: url(id),
        title: null,
        topic_id: null,
        article_words: null,
      }),
    ),
  ]);
}

async function noTextStored(instance: Instance, id: number): Promise<void> {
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

function watchedRepairs(instance: Instance): void {
  instance.database.exec("create table seen_dropped (dropped text)");
  instance.database.exec(
    "create trigger seen_drop after update of cursor on restores begin insert into seen_dropped values (new.dropped); end",
  );
}

function repairedInBoundUnits(instance: Instance, missingFiles: number): void {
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

type Restore = (
  changed: Entries,
  prepare: (into: Instance) => Promise<void>,
) => Promise<Readonly<Pick<SettledStatus<"done">, "missingFiles">>>;

export async function missingTextRestored(
  entries: Entries,
  id: number,
  restore: Restore,
): Promise<void> {
  const held: Array<Instance> = [];
  const restoredInto = async (zip: Entries) => {
    await held.at(-1)?.close();
    const done = await restore(zip, (into) => {
      held.push(into);
      watchedRepairs(into);

      return Promise.resolve();
    });
    const into = held.at(-1);

    assert.ok(into !== undefined);

    return { done, into };
  };
  const first = await restoredInto(withoutEntry(entries, `${rootOf(entries)}${postTextKey(id)}`));

  assert.equal(first.done.missingFiles, 1);
  assert.equal(first.into.database.rowCount("item_file_objects", "absent = 0"), 0);
  await noTextStored(first.into, id);

  const second = await restoredInto(withLongKeyItems(entries));

  repairedInBoundUnits(second.into, second.done.missingFiles);
}
