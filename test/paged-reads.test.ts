import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { watchedStatements } from "./database-connection.ts";
import { Instance } from "./instance.ts";
import { seedTopicItems } from "./pin-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";
import { sortedReadsOf, wholeReadsOf } from "./statement-plans.ts";

const ROWS = 101;

const NUMBERS = `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(ROWS)})`;

const VALUES: Readonly<Record<string, string>> = { key: "topic 1" };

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
    ${NUMBERS} insert into topics (id, key, name) select i, 'topic ' || i, 'Topic ' || i from n;
    ${NUMBERS} insert into tags (id, key, name) select i, 'tag ' || i, 'Tag ' || i from n;
    ${NUMBERS} insert into log_entries (action, at, path) select 'vault-file-skipped', i, i || '.md' from n;`);
  seedTopicItems(instance, { topicId: 1, from: 1, items: ROWS });
  instance.database.script(`
    ${NUMBERS} insert into highlights (item_id, exact, prefix, suffix, hint, created_at, status)
    select i, 'kept', '', '', 0, i, 'lost' from n;`);

  for (let from = 2; from <= ROWS; from += 1) {
    seedProposal(instance, "tag-merge", { fromTagId: from, intoTagId: 1 });
  }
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

  it("answers every documented list from an index, and counts the library with the first page only", async () => {
    const { paths } = DocumentSchema.parse(
      JSON.parse((await instance.send("GET", "/api/openapi.json")).body),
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
      const path = route.replaceAll(/\{(?<name>\w+)\}/gu, (_, name: string) => {
        const value = VALUES[name];

        assert.ok(value !== undefined, `${route}: give {${name}} a value in VALUES`);

        return encodeURIComponent(value);
      });

      for (const order of orders) {
        const asked = `${path}?${order}`;
        const first = await pageOf(asked);
        const { next } = first.page;

        assert.ok(next !== null, `${asked}: seed more rows than one page holds`);

        const later = await pageOf(`${asked}&cursor=${encodeURIComponent(next)}`);
        const paged = changed(first.statements, later.statements);

        assert.ok(paged.length > 0, `${asked}: both pages ask the same, so no list is judged`);
        assert.notDeepEqual(later.page, first.page, `${asked}: the cursor goes nowhere`);

        const advice = [
          ...sortedReadsOf(database, paged),
          ...wholeReadsOf(database, later.statements),
        ];

        slow.push(...advice.map((found) => `${asked} ${found}`));
      }
    }

    assert.deepEqual(slow, []);
  });
});
