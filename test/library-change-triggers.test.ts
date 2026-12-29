import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { libraryChangeTriggers } from "../src/features/backup/core/library-change-triggers.ts";
import { itemRevisionTriggers } from "../src/features/item/core/item-revision-triggers.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const PASSAGE = "quartz seam";

const TRIGGER_WRITE =
  /\b(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+(?:main\.)?["`]?(?!set\b)(\w+)/giu;

const APPROVED_WRITES = {
  ai_settings_revision: ["settings"],
  item_revisions: [
    "digests",
    "github_repos",
    "highlights",
    "item_tags",
    "items",
    "media",
    "notes",
    "related_items",
    "thread_comments",
    "threads",
  ],
  library_changes: [...Object.keys(BACKUP_TABLES), "jobs", "pending_pages"].toSorted(),
  proposals: [
    "highlight_lost_proposals",
    "items_disagree_proposals",
    "overview_gap_proposals",
    "tag_merge_proposals",
    "topic_merge_proposals",
  ],
  search_words: ["search_parts"],
};

function tablesWritten(trigger: string): ReadonlyArray<string> {
  const body = trigger.slice(trigger.search(/\bbegin\b/iu));

  return Array.from(body.matchAll(TRIGGER_WRITE), ([, written = ""]) => written);
}

const TriggerSchema = z.object({ name: z.string(), table: z.string(), sql: z.string() });

const ChangeSchema = z.object({ table_name: z.string(), row_key: z.string() });

const WrittenSchema = z.object({ itemRevision: z.number() });

let instance: Instance;

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
});

afterAll(() => instance.close());

const loggedChanges = () =>
  instance.database.rows(
    ChangeSchema,
    "select distinct table_name, row_key from library_changes order by table_name, row_key",
  );

describe("the library logs the key of every changed row of an exported table while an Export runs", () => {
  it("has the generated triggers on every exported table, on pending_pages and on jobs, and no other trigger that logs a change", () => {
    const generated = libraryChangeTriggers().toSorted((left, right) =>
      left.name.localeCompare(right.name),
    );
    const held = instance.database.rows(
      TriggerSchema,
      "select name, tbl_name as \"table\", sql from sqlite_master where type = 'trigger' and sql like '%library_changes%' order by name",
    );

    assert.deepEqual(
      [...new Set(generated.map(({ table }) => table))].toSorted(),
      [...Object.keys(BACKUP_TABLES), "pending_pages", "jobs"].toSorted(),
    );
    assert.deepEqual(held, generated);
  });

  it("logs nothing while no Export runs, and logs an Item and each row deleted with it while one runs", async () => {
    const id = await paste(instance, "logged", {
      title: "Logged",
      postText: textHolding(PASSAGE),
      tags: ["garnet"],
    });
    const highlight = await keepPassage(instance, id, PASSAGE);
    const { note } = await instance.detail(id);

    await instance.read("PUT", `/api/items/${String(id)}/note`, WrittenSchema, {
      body: "A note.",
      revision: note.revision,
    });
    assert.deepEqual(loggedChanges(), []);

    const [tag] = instance.database.rows(
      z.object({ tag_id: z.number() }),
      "select tag_id from item_tags where item_id = ?",
      id,
    );
    const [digest] = instance.database.rows(
      z.object({ id: z.number() }),
      "select id from digests where item_id = ?",
      id,
    );

    instance.database.exec(
      "insert into exports (state, created_at, updated_at, tally, changes_from) values ('running', 1, 1, '{}', 0)",
    );
    assert.equal((await instance.send("DELETE", `/api/items/${String(id)}`)).status, 204);
    instance.database.exec("update exports set state = 'failed', failure = 'cancelled'");

    const keys = new Set(loggedChanges().map((change) => `${change.table_name} ${change.row_key}`));
    const item = `[${String(id)}]`;

    assert.deepEqual(
      [
        `items ${item}`,
        `digests [${String(digest?.id)}]`,
        `notes ${item}`,
        `highlights [${String(highlight)}]`,
        `item_tags [${String(id)},${String(tag?.tag_id)}]`,
      ].filter((key) => !keys.has(key)),
      [],
    );
  });
});

it("writes by trigger only the approved tables, each after a change of an approved table", () => {
  const triggers = instance.database.rows(
    TriggerSchema,
    "select name, tbl_name as \"table\", sql from sqlite_master where type = 'trigger'",
  );
  const sources = Map.groupBy(
    triggers.flatMap(({ table, sql }) => tablesWritten(sql).map((written) => ({ written, table }))),
    ({ written }) => written,
  );
  assert.deepEqual(
    Object.fromEntries(
      Array.from(sources, ([written, from]) => [
        written,
        [...new Set(from.map(({ table }) => table))].toSorted(),
      ]),
    ),
    APPROVED_WRITES,
  );
});

describe("the database raises an Item's revision with each stored change to what the Item shows", () => {
  it("has the generated triggers on items and on every table that holds a part of an Item, and no other trigger that writes a revision", () => {
    const generated = itemRevisionTriggers().toSorted((left, right) =>
      left.name.localeCompare(right.name),
    );
    const held = instance.database.rows(
      TriggerSchema,
      "select name, tbl_name as \"table\", sql from sqlite_master where type = 'trigger' and sql like '%item_revisions%' order by name",
    );

    assert.deepEqual(held, generated);
  });
});
