import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { servedDocument } from "../src/http/served-document.ts";
import { watchedStatements } from "./database-connection.ts";
import { Instance } from "./instance.ts";
import { sortedReadsOf } from "./statement-plans.ts";
import { seedTopicItems } from "./topic-fixtures.ts";
import { waitingFrom } from "./waiting-fixtures.ts";

const ROWS = 101;

const NUMBERS = `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(ROWS)})`;

const ParametersSchema = z
  .array(
    z.object({
      name: z.string(),
      in: z.enum(["path", "query", "header"]),
      schema: z.looseObject({ enum: z.array(z.string()).optional() }),
    }),
  )
  .default([]);

const DocumentSchema = z.object({
  paths: z.record(
    z.string(),
    z.object({
      parameters: ParametersSchema,
      get: z.object({ parameters: ParametersSchema }).optional(),
    }),
  ),
});

const PageSchema = z.looseObject({ next: z.string().nullable() });

const ORDER = /^(?:sort|order)/iu;

const READ = /^\s*(?:select|with)\b/iu;

function seed(instance: Instance): void {
  instance.database.script(`
    ${NUMBERS} insert into topics (id, key, name) select i, 'topic ' || i, 'Topic ' || i from n;`);
  seedTopicItems(instance, { topicId: 1, from: 1, items: ROWS });
  instance.database.exec("update items set topic_id = id");
  instance.database.script(`
    ${NUMBERS} insert into highlights (item_id, exact, prefix, suffix, hint, created_at, status)
    select i, 'kept', '', '', 0, i, 'gone' from n;`);
  instance.database.script(waitingFrom(1, ROWS));
}

type Parameter = z.infer<typeof ParametersSchema>[number];

function changed(
  first: ReadonlyArray<string>,
  later: ReadonlyArray<string>,
): ReadonlyArray<string> {
  return [
    ...first.filter((statement) => !later.includes(statement)),
    ...later.filter((statement) => !first.includes(statement)),
  ];
}

function ordersOf({ name, schema }: Readonly<Parameter>): ReadonlyArray<string> {
  return ORDER.test(name) ? (schema.enum ?? []).map((value) => `${name}=${value}`) : [];
}

describe("a page of a long list costs a page, not the library", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    seed(instance);
  });

  afterAll(() => instance.close());

  async function pageOf(path: string) {
    const statements: Array<string> = [];
    using _ = watchedStatements(({ sql }) => {
      if (READ.test(sql)) statements.push(sql);
    });
    const page = await instance.read("GET", path, PageSchema);

    assert.notEqual(statements.length, 0, `${path}: no statement was seen, so no plan is judged`);

    return { page, statements };
  }

  it("finds New Items by the To read index on both pages", async () => {
    using database = new DatabaseSync(instance.databaseFile, { readOnly: true });
    const path = "/api/v1/items?view=to-read";
    const first = await pageOf(path);
    assert.ok(first.page.next !== null);
    const later = await pageOf(`${path}&cursor=${encodeURIComponent(first.page.next)}`);
    for (const { statements } of [first, later]) {
      const plans = statements
        .filter((statement) => /order by/iu.test(statement))
        .flatMap((statement) => database.prepare(`explain query plan ${statement}`).all());
      assert.match(JSON.stringify(plans), /SEARCH .*items_opened_saved_at_id .*opened=/u);
    }
  });

  it("answers every documented list from an index, in every order that it offers", async () => {
    const { paths } = DocumentSchema.parse(
      JSON.parse(servedDocument(instance.app, false, "/api/")),
    );
    const lists = Object.entries(paths).flatMap(([route, { parameters, get }]) => {
      const asked = [...parameters, ...(get?.parameters ?? [])];

      return asked.some(({ name }) => name === "cursor")
        ? [{ route, orders: ["", ...asked.flatMap((parameter) => ordersOf(parameter))] }]
        : [];
    });

    using database = new DatabaseSync(instance.databaseFile, { readOnly: true });

    assert.notEqual(lists.length, 0);

    const slow: Array<string> = [];

    for (const { route, orders } of lists) {
      assert.doesNotMatch(route, /\{/u, `${route}: give its parameter a value`);

      for (const order of orders) {
        const asked = `${route}?${order}`;
        const first = await pageOf(asked);
        const { next } = first.page;

        assert.ok(next !== null, `${asked}: seed more rows than one page holds`);

        const later = await pageOf(`${asked}&cursor=${encodeURIComponent(next)}`);
        const paged = changed(first.statements, later.statements);
        const rows = Object.keys(later.page).filter((key) => Array.isArray(later.page[key]));

        assert.ok(paged.length > 0, `${asked}: both pages ask the same, so no list is judged`);
        assert.notEqual(rows.length, 0, `${asked}: a page needs rows`);
        for (const key of rows) {
          assert.notDeepEqual(
            later.page[key],
            first.page[key],
            `${asked}: the cursor goes nowhere`,
          );
        }

        slow.push(...sortedReadsOf(database, paged).map((found) => `${asked} ${found}`));
      }
    }

    assert.deepEqual(slow, []);
  });
});
