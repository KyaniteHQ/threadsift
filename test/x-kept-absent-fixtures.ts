import { X_POST_ABSENT } from "../src/core/contract/x-read-note.ts";
import { publishFetched } from "../src/features/item/core/item-publish.ts";
import type { Instance } from "./instance.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";

const KEPT_ABSENT = "1000000000000000314";

export const KEPT_ABSENT_SEEN = {
  answer: { kind: "applied", removed: 1, refreshed: 0 },
  text: 0,
  generation: 1,
};

const ABSENT_READ = {
  concluded: X_POST_ABSENT,
  title: null,
  columns: null,
  images: [],
  files: { written: [], superseded: [] },
  supplied: null,
  unchangedAt: null,
  sameTextAt: null,
};

export async function publishedAbsent(instance: Instance, itemId: number) {
  const { db } = instance.core;
  const { writes } = await publishFetched(db, { itemId }, ABSENT_READ);
  const [first, ...rest] = writes;

  if (first !== undefined) await db.batch([first, ...rest]);
}

export async function keptAbsentSeen(instance: Instance) {
  const { database } = instance;
  const itemId = insertedXItem(instance, KEPT_ABSENT);

  database.exec("update items set post_text = 'saved post text' where id = ?", itemId);
  await publishedAbsent(instance, itemId);

  const answer = await appliedUnderLease(
    instance,
    [{ id: KEPT_ABSENT, action: "delete" }],
    Date.now(),
  );

  return {
    answer,
    text: database.rowCount("items", "id = ? and post_text is not null", itemId),
    generation: database.count("select generation as n from items where id = ?", itemId),
  };
}
