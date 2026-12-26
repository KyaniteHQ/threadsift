import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { describe, it } from "vitest";

import { vaultSettings } from "../src/core/schema/schema.ts";
import {
  logMonthAt,
  logMonthColumn,
  logMonthFile,
  logMonthOfFile,
  logMonthRange,
} from "../src/core/schema/vault-log-month.ts";
import { sameDestination } from "../src/core/schema/vault-tables.ts";
import { instanceDatabase } from "./instance-database.ts";

const FIRST_MS = Date.UTC(2026, 11, 1);
const NEXT_MS = Date.UTC(2027, 0, 1);

describe("the month file of the Log in the Vault", () => {
  it("holds the month from its first to its last millisecond, in the app and in the database", async () => {
    using stored = instanceDatabase();
    const month = logMonthAt(FIRST_MS);

    assert.deepEqual(logMonthRange(month), { start: FIRST_MS, end: NEXT_MS });

    for (const at of [FIRST_MS, NEXT_MS - 1]) {
      const [row] = await stored.db
        .select({ month: logMonthColumn(sql`${at}`) })
        .from(sql`(select 1)`);

      assert.deepEqual([logMonthAt(at), row?.month], [month, month]);
    }

    assert.notEqual(logMonthAt(NEXT_MS), month);
  });

  it("has a year of four digits in its name", () => {
    const early = logMonthAt(Date.parse("0987-03-01T00:00:00Z"));

    assert.equal(logMonthFile(early), "0987-03.md");
    assert.equal(logMonthOfFile("0987-03.md"), early);
  });
});

it("a Vault on another branch of the same repository is another Vault", async () => {
  using stored = instanceDatabase();
  const { db } = stored;
  const saved = { mode: "github", repository: "owner/vault", branch: "main" } as const;

  await db.insert(vaultSettings).values({ id: 1, ...saved, sealedToken: "sealed" });

  const isSaved = (branch: string) =>
    db.$count(vaultSettings, sameDestination({ ...saved, branch }));

  assert.deepEqual([await isSaved("main"), await isSaved("notes")], [1, 0]);
});
