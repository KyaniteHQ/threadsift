import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { BACKUP_TABLES } from "../src/core/kernel/backup-tables.ts";
import { itemRevisionTriggers } from "../src/core/kernel/item-revision-triggers.ts";
import { libraryChangeTriggers } from "../src/core/kernel/library-change-triggers.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const PASSAGE = "quartz seam";

const TriggerSchema = z.object({ name: z.string(), table: z.string(), sql: z.string() });

const ChangeSchema = z.object({ table_name: z.string(), row_key: z.string() });

const WrittenSchema = z.object({ itemRevision: z.number() });

const RevisedSchema = z.object({
  items: z.array(z.object({ id: z.number(), revision: z.number() })),
});

describe("the library logs the key of every changed row of an exported table while an Export runs", () => {
  let instance: Instance;

  const logged = () =>
    instance.database.rows(
      ChangeSchema,
      "select distinct table_name, row_key from library_changes order by table_name, row_key",
    );

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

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
    assert.deepEqual(logged(), []);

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
      "insert into exports (state, created_at, updated_at) values ('running', 1, 1)",
    );
    assert.equal((await instance.send("DELETE", `/api/items/${String(id)}`)).status, 204);
    instance.database.exec("update exports set state = 'failed', failure = 'cancelled'");

    const keys = new Set(logged().map((change) => `${change.table_name} ${change.row_key}`));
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

describe("the database raises an Item's revision with each stored change to what the Item shows", () => {
  let instance: Instance;

  const shown = async (id: number) => {
    const [detail, page] = await Promise.all([
      instance.detail(id),
      instance.read("GET", "/api/items", RevisedSchema),
    ]);

    assert.equal(page.items.find((item) => item.id === id)?.revision, detail.revision);

    return detail;
  };

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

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

  it("gives the list row and the Reader one new revision after a Highlight, after a Note and after the Highlight is removed, answers each of the three with that revision, and keeps the revision after a Reading progress", async () => {
    const id = await paste(instance, "revised", {
      title: "Revised",
      postText: textHolding(PASSAGE),
    });
    const start = await shown(id);
    const highlights = `/api/items/${String(id)}/highlights`;
    const passage = {
      target: { kind: "post" },
      revision: start.highlights.revisions.post,
      selector: selectorIn(start.postText ?? "", PASSAGE),
    };
    const kept = await instance.read("POST", highlights, WrittenSchema, passage);
    const highlighted = await shown(id);
    const keptAgain = await instance.read("POST", highlights, WrittenSchema, passage);
    const saved = await instance.read("PUT", `/api/items/${String(id)}/note`, WrittenSchema, {
      body: "A note.",
      revision: start.note.revision,
    });
    const noted = await shown(id);
    const progress = await instance.send("PUT", `/api/items/${String(id)}/reading-progress`, {
      percent: 55,
      database: instance.database.libraryName(),
      revision: noted.highlights.revisions.post,
      itemRevision: noted.revision,
    });
    const read = await shown(id);
    const [highlight] = highlighted.highlights.items;
    const removed = await instance.read(
      "DELETE",
      `${highlights}/${String(highlight?.id)}`,
      WrittenSchema,
    );
    const unmarked = await shown(id);

    assert.ok(highlighted.revision > start.revision);
    assert.ok(noted.revision > highlighted.revision);
    assert.deepEqual([progress.status, read.readingProgress], [200, 55]);
    assert.equal(read.revision, noted.revision);
    assert.ok(unmarked.revision > read.revision);
    assert.deepEqual(
      [kept.itemRevision, keptAgain.itemRevision, saved.itemRevision, removed.itemRevision],
      [highlighted.revision, highlighted.revision, noted.revision, unmarked.revision],
    );
  });
});
