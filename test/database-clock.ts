import type { TestContext } from "node:test";

import { sql } from "drizzle-orm";

import { DATABASE_NOW } from "../src/core/kernel/sql-expressions.ts";
import type { Instance } from "./instance.ts";

export async function clockOf(t: TestContext, db: Instance["core"]["db"], now: number) {
  const { queryChunks } = DATABASE_NOW;
  const own = [...queryChunks];

  await db.run(sql`create table test_clock (now integer not null)`);
  await db.run(sql`insert into test_clock values (${now})`);
  queryChunks.splice(0, own.length, ...sql`(select now from test_clock)`.queryChunks);
  t.after(() => queryChunks.splice(0, queryChunks.length, ...own));
  t.mock.timers.enable({ apis: ["Date"], now });

  return async (at: number) => {
    t.mock.timers.setTime(at);
    await db.run(sql`update test_clock set now = ${at}`);
  };
}
