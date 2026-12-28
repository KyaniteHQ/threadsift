import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { it } from "vitest";

import { inArray, notInArray } from "../src/core/kernel/sql-expressions.ts";
import { items } from "../src/core/schema/schema.ts";

it("types a list of any length as an error, and passes a list written out to drizzle", () => {
  const ids: ReadonlyArray<number> = [1, 2];
  const addresses = ids.map((id) => `https://example.com/${String(id)}`);
  const views = ["reader"] as const;
  const repeated = Array.from({ length: 101 }, () => "reader" as const);
  const open = [
    // @ts-expect-error a few possible values do not bound how often each repeats
    inArray(sql<string>`view`, repeated),
    // @ts-expect-error ids read from a table have no written length
    inArray(items.id, ids),
    // @ts-expect-error built values have no written length
    notInArray(items.originalUrl, addresses),
    // @ts-expect-error a written value does not bound the list spread after it
    inArray(items.id, [0, ...ids]),
    // @ts-expect-error a value of another type is not the column's
    inArray(items.id, ["1"]),
  ];
  const bounded = [
    inArray(items.id, [1, 2]),
    notInArray(sql<string>`view`, views),
    inArray(items.id, sql`(select 1)`),
  ];

  assert.equal(open.length, 5);
  assert.deepEqual(
    bounded.map((condition) => new SQLiteSyncDialect().sqlToQuery(condition).params),
    [[1, 2], ["reader"], []],
  );
});
