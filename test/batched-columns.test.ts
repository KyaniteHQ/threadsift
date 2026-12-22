import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { eq, sql } from "drizzle-orm";

import type { Database } from "../src/core/kernel/database.ts";
import { digests, items } from "../src/core/kernel/schema.ts";
import { instanceDatabase } from "./instance-database.ts";

const DIGEST_ID = sql<number>`${digests.id}`;

const withDigestId = (db: Database, name: string) =>
  db
    .select({ id: items.id, digest: DIGEST_ID.as(name) })
    .from(items)
    .innerJoin(digests, eq(digests.itemId, items.id));

describe("a query of a batch on the container", () => {
  it("is refused when it returns two columns of one name, because a D1 batch keeps only one", async () => {
    using database = instanceDatabase();
    const { db } = database;

    await assert.rejects(db.batch([withDigestId(db, "id")]), /two columns named id/u);
    assert.deepEqual(await db.batch([withDigestId(db, "digest_id")]), [[]]);
    assert.deepEqual(await withDigestId(db, "id"), []);
  });
});
