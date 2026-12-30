import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it } from "vitest";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { createAgentToken } from "./agent-token.ts";
import { everyRow } from "./guarded-delete-fixtures.ts";
import { inOrder } from "./library-fixtures.ts";
import { opens, storedItem } from "./reading-fixtures.ts";
import { TARGETS } from "./reading-targets.ts";
import { RELEASE_LIBRARY, libraryHeld } from "./x-withdraw-fixtures.ts";

const OPENED_BEFORE = {
  "started in an older build": { readingProgress: 40 },
  "read in an older build": { readingProgress: 100, readToEnd: true },
  "marked as read in an older build": { readToEnd: true },
} as const;

const openedPath = (id: number) => `/api/items/${String(id)}/opened`;

for (const target of TARGETS) {
  it(`${target.name} keeps that an Item was opened, once and for good, and changes nothing else`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db, { postText: null });
    const other = await storedItem(db);
    const before = await instance.detail(id);

    assert.equal(before.opened, false);
    await opens(instance, id);
    assert.deepEqual(await instance.detail(id), { ...before, opened: true });

    const after = await everyRow(db);

    await opens(instance, id);
    assert.deepEqual(await everyRow(db), after);
    assert.equal((await instance.detail(other)).opened, false);
  });

  it(`${target.name} shows an Item with stored progress as opened, and opening it leaves what is stored`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await inOrder(Object.entries(OPENED_BEFORE), async ([what, columns]) => {
      const id = await storedItem(db, columns);
      const before = await everyRow(db);

      assert.equal((await instance.detail(id)).opened, true, what);
      await opens(instance, id);
      assert.deepEqual(await everyRow(db), before, what);
    });
  });

  it(`${target.name} opens no Item for another library, an agent or during a Restore`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const id = await storedItem(db);
    const token = await createAgentToken(instance, "all scopes", {
      scopes: ["read", "add", "digest", "delete"],
    });
    const put = async (item: number, library = instance.database.libraryName()) =>
      (await instance.send("PUT", openedPath(item), null, { [DATABASE_HEADER]: library })).status;

    assert.deepEqual([await put(id + 1000), await put(id, "other")], [404, 412]);
    assert.equal((await instance.sendWithToken(token.value, "PUT", openedPath(id))).status, 403);
    await libraryHeld(db);
    assert.equal(await put(id), 503);
    await db.run(sql.raw(RELEASE_LIBRARY));
    assert.equal((await instance.detail(id)).opened, false);
    assert.equal(await put(id), 204);
  });
}
