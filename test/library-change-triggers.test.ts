import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { libraryChangeTriggers } from "../src/features/backup/core/library-change-triggers.ts";
import { itemRevisionTriggers } from "../src/features/item/core/item-revision-triggers.ts";
import { layout } from "../tools/oxlint/threadsift/shared/core-layout.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const PASSAGE = "quartz seam";

const TRIGGER_WRITE =
  /\b(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+(?:main\.)?["`]?(?!set\b)(?<written>\w+)/giu;

const EXPORTED = "every exported table";

function tablesWritten(trigger: string): ReadonlyArray<string> {
  const body = trigger.slice(trigger.search(/\bbegin\b/iu));

  return Array.from(body.matchAll(TRIGGER_WRITE), ({ groups }) => groups?.["written"] ?? "");
}

it("reads the written table from each form of a write in a trigger", () => {
  const forms = [
    "delete from held;",
    "delete from held\n",
    "replace into held (a) values (1);",
    "update or ignore held set a = 1;",
    "update main.held set a = 1;",
    "insert or replace into `held` default values;",
    "insert into held with x as (select 1) select * from x;",
    "insert into held (a) values (1) on conflict do update set a = 2;",
  ];

  assert.deepEqual(
    forms.map((form) => tablesWritten(`create trigger t after update on other begin ${form} end`)),
    forms.map(() => ["held"]),
  );
});

const TriggerSchema = z.object({ name: z.string(), table: z.string(), sql: z.string() });

const ChangeSchema = z.object({ table_name: z.string(), row_key: z.string() });

const WrittenSchema = z.object({ itemRevision: z.number() });

describe("the library logs the key of every changed row of an exported table while an Export runs", () => {
  let instance: Instance;

  const logged = () =>
    instance.database.rows(
      ChangeSchema,
      "select distinct table_name, row_key from library_changes order by table_name, row_key",
    );

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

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

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("writes by trigger only the tables that triggerWrites lists, after changes of the tables it lists", () => {
    const triggers = instance.database.rows(
      TriggerSchema,
      "select name, tbl_name as \"table\", sql from sqlite_master where type = 'trigger'",
    );
    const sources = Map.groupBy(
      triggers.flatMap(({ table, sql }) =>
        tablesWritten(sql).map((written) => ({ written, table })),
      ),
      ({ written }) => written,
    );
    const { library_changes: logged = [], ...listed } = layout.triggerWrites;

    assert.deepEqual(
      Object.fromEntries(
        Array.from(sources, ([written, from]) => [
          written,
          [...new Set(from.map(({ table }) => table))].toSorted(),
        ]),
      ),
      {
        ...listed,
        library_changes: logged
          .flatMap((source) => (source === EXPORTED ? Object.keys(BACKUP_TABLES) : [source]))
          .toSorted(),
      },
    );
  });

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
