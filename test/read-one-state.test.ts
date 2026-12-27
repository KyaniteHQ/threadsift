import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { watchedStatements } from "./database-connection.ts";
import { Instance } from "./instance.ts";
import { keepPassage } from "./lost-highlight-fixtures.ts";

const NameSchema = z.object({ name: z.string() });

const DocumentSchema = z.looseObject({
  paths: z.record(
    z.string(),
    z.looseObject({
      get: z
        .looseObject({
          parameters: z
            .array(
              z.looseObject({
                in: z.string(),
                name: z.string(),
                schema: z.looseObject({ enum: z.array(z.string()).optional() }),
              }),
            )
            .default([]),
        })
        .optional(),
    }),
  ),
});

const TABLES_OF_ITEMS =
  "select name from sqlite_schema where type = 'table' and exists (select 1 from pragma_table_info(sqlite_schema.name) as held where held.name = 'item_id')";

const COLUMNS_OF_ITEMS =
  "select name from pragma_table_info('items') where name not in ('id', 'normalized_url', 'original_url', 'saved_at')";

const TRIGGERS = "select name from sqlite_schema where type = 'trigger'";

const HELD_BY_THE_READ = "database is locked";

const NOWHERE = -1;

const page = (animal: string) => ({
  url: `https://example.com/${animal}`,
  page: { title: `About the ${animal}`, markdown: `The ${animal} sleeps. `.repeat(40) },
  digest: {
    title: `On the ${animal}`,
    topic: `Topic of the ${animal}`,
    tags: [animal],
    summary: `It sleeps, the ${animal}.`,
    keyPoints: [`The ${animal} sleeps`],
    keptComments: [],
  },
});

const EXAMPLES: Readonly<Record<string, ReadonlyArray<string>>> = {
  q: ["walrus"],
  topic: ["topic of the walrus"],
  tag: ["walrus"],
  url: ["https://example.com/walrus"],
  key: ["topic of the walrus"],
  id: ["1"],
  without: ["2"],
  reading: ["1"],
  cursor: [],
};

const examplesOf = (path: string, name: string, listed?: ReadonlyArray<string>) => {
  const values = listed ?? EXAMPLES[name];

  assert.ok(values !== undefined, `an example of the parameter ${name} of ${path}`);

  return values.map((value) => encodeURIComponent(value));
};

const NOT_OF_THE_LIBRARY = /\/(?:imports|settings|files|export|restore|ai-tasks)\//u;

describe("a read of the library while a write lands", () => {
  let instance: Instance;
  let writer: DatabaseSync;
  const reads: Array<string> = [];
  let isTraded = false;

  const trade = () => {
    const columns = z.array(NameSchema).parse(writer.prepare(COLUMNS_OF_ITEMS).all());
    const names = columns.map(({ name }) => `"${name}"`).join(", ");

    writer.exec("begin immediate");

    try {
      for (const { name } of z.array(NameSchema).parse(writer.prepare(TABLES_OF_ITEMS).all())) {
        for (const [from, to] of [
          [1, NOWHERE],
          [2, 1],
          [NOWHERE, 2],
        ]) {
          writer.exec(
            `update "${name}" set item_id = ${String(to)} where item_id = ${String(from)}`,
          );
        }
      }

      writer.exec(`create temp table held as select * from items where id in (1, 2)`);
      writer.exec(
        `update items set (${names}) = (select ${names} from temp.held where held.id = 3 - items.id) where id in (1, 2)`,
      );
      writer.exec("drop table temp.held");
      writer.exec("commit");
    } catch (error) {
      writer.exec("rollback");
      throw error;
    }
    isTraded = !isTraded;
  };

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    for (const animal of ["walrus", "otter"]) {
      const { item } = await instance.read(
        "POST",
        "/api/items",
        SavedItemResponseSchema,
        page(animal),
      );

      await instance.settledItem(item.id);
      await keepPassage(instance, item.id, `The ${animal} sleeps`);
    }

    writer = new DatabaseSync(instance.databaseFile, { timeout: 0 });
    writer.exec("pragma foreign_keys = off");

    for (const { name } of z.array(NameSchema).parse(writer.prepare(TRIGGERS).all())) {
      writer.exec(`drop trigger "${name}"`);
    }

    const document = await instance.read("GET", "/api/openapi.json", DocumentSchema);

    for (const [path, { get }] of Object.entries(document.paths)) {
      if (get === undefined || NOT_OF_THE_LIBRARY.test(path)) continue;

      const plain = path.replaceAll(
        /\{(\w+)\}/gu,
        (_, name: string) => examplesOf(path, name)[0] ?? "",
      );

      reads.push(plain);

      for (const { name, schema, in: place } of get.parameters) {
        if (place !== "query") continue;

        for (const value of examplesOf(path, name, schema.enum)) {
          reads.push(`${plain}?${name}=${value}`);
        }
      }
    }
  });

  afterAll(async () => {
    writer.close();
    await instance.close();
  });

  const answerOf = async (path: string) => {
    const { status, body } = await instance.send("GET", path, null, {
      [DATABASE_HEADER]: instance.database.libraryName(),
    });

    return `${String(status)} ${body}`;
  };

  it("answers with the library as it was before the write or as it is after it", async () => {
    const torn: Array<string> = [];
    const refused = new Set<string>();
    let ran = 0;
    let tradeAt = 0;
    let landed = 0;

    using watch = watchedStatements(({ database }) => {
      if (database === writer) return;

      ran += 1;

      if (ran !== tradeAt) return;

      try {
        trade();
        landed += 1;
      } catch (error) {
        if (!String(error).includes(HELD_BY_THE_READ)) refused.add(String(error));
      }
    });

    assert.ok(Symbol.dispose in watch && reads.length > 0);

    for (const path of reads) {
      ran = 0;

      const before = await answerOf(path);
      const statements = ran;

      trade();

      const after = await answerOf(path);

      trade();

      if (before === after) continue;

      for (let at = 1; at <= statements; at += 1) {
        ran = 0;
        tradeAt = at;

        const answer = await answerOf(path);

        tradeAt = 0;

        if (isTraded) trade();
        if (answer !== before && answer !== after) {
          torn.push(`${path} mixes both when the write lands at statement ${String(at)}`);
        }
      }
    }

    assert.ok(landed > 0, "a write lands during a read");
    assert.deepEqual([...refused, ...torn], []);
  });
});
