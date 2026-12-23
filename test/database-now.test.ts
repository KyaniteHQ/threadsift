import assert from "node:assert/strict";
import { it } from "node:test";

import { sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";

import { DAY_MS, startOfUtcDay } from "../src/core/contract/time-units.ts";
import { DATABASE_DAY, DATABASE_NOW } from "../src/core/kernel/sql-expressions.ts";
import { TARGETS } from "./reading-fixtures.ts";

const NOW = "'now'";

const MIDNIGHTS = ["2024-02-29", "2026-12-23", "2027-01-01", "2038-01-19", "2100-03-01"].map(
  (day) => Date.parse(day),
);

const TIMES = [...MIDNIGHTS, ...MIDNIGHTS.map((day) => day + DAY_MS / 2 + 1)].flatMap((from) =>
  Array.from({ length: 400 }, (_, ms) => from - 200 + ms),
);

function readAt(expression: typeof DATABASE_NOW) {
  const text = new SQLiteSyncDialect().sqlToQuery(expression).sql;

  assert.equal(text.split(NOW).length, 2, "the expression reads the clock once");

  return sql<number>`${sql.raw(text.replace(NOW, "clock.value"))}`;
}

for (const target of TARGETS) {
  it(`${target.name} reads the clock of the database to the exact millisecond, and the UTC day from its first one`, async (t) => {
    const { instance } = await target(t);
    const clock = JSON.stringify(TIMES.map((time) => new Date(time).toISOString()));
    const read = await instance.core.db
      .select({ now: readAt(DATABASE_NOW), day: readAt(DATABASE_DAY) })
      .from(sql`json_each(${clock}) as clock`)
      .orderBy(sql`clock.key`);

    assert.deepEqual(
      read,
      TIMES.map((time) => ({ now: time, day: startOfUtcDay(time) })),
    );
  });
}
