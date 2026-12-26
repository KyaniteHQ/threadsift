import assert from "node:assert/strict";

import { it } from "vitest";

import { DIGEST_TAGS_MAX } from "../src/core/contract/digest-text.ts";
import { restoreChanges } from "../src/core/schema/schema.ts";
import { heldTable, tablesOverItemLimit } from "../src/features/backup/core/restore-changes.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { instanceDatabase } from "./instance-database.ts";
import { fresh, restoredVersion, savedText } from "./restore-generation-fixtures.ts";

const LATE_JOB = 900;

it("takes an Item with the most Tags allowed and refuses one with one more", async () => {
  using stored = instanceDatabase();
  const { db } = stored;
  const tag = (id: number) =>
    db
      .insert(restoreChanges)
      .values({ tableName: heldTable("item_tags"), rowKey: JSON.stringify([1, id]), pass: 1 });

  for (let id = 1; id <= DIGEST_TAGS_MAX; id += 1) await tag(id);
  assert.equal(await tablesOverItemLimit(db), undefined);

  await tag(DIGEST_TAGS_MAX + 1);
  assert.equal(await tablesOverItemLimit(db), "item_tags");
});

it("gives no later job a number that a restored file already has in its name", async (t) => {
  const source = await fresh(t);
  const { id, key } = await savedText(source);
  const late = `items/${String(id)}/post-${String(LATE_JOB)}-0.md`;
  const { files } = source.core;
  const text = await files.get(key);

  assert.ok(text !== null);
  await files.put(late, new Uint8Array(await new Response(text).arrayBuffer()));
  source.database.exec("update items set post_text_key = ? where id = ?", late, id);

  const target = await fresh(t);

  await restoredVersion(target, await exportedZip(source));

  const last = target.database.count("select seq as n from sqlite_sequence where name = 'jobs'");

  assert.ok(last >= LATE_JOB, `the last job number is ${String(last)}`);
});
