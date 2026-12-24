import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";
import { it, vi } from "vitest";

import type { Instance } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { thread } from "./x-thread-fixtures.ts";

type Detail = Awaited<ReturnType<Instance["detail"]>>;

function passageRead(queries: Parameters<Instance["core"]["db"]["batch"]>[0]): boolean {
  return queries.some(
    (query) => is(query, SQLiteSelectBase) && query.toSQL().sql.includes('from "digest_x_posts"'),
  );
}

export function withdrawnQuote(instance: Instance, id: string) {
  return appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());
}

export function passageRaces(
  current: () => Instance,
  stored: (value: ReturnType<typeof thread>, quoted: string | null) => Promise<Detail>,
  marked: (detail: Detail, passage: string) => Promise<void>,
  fetches: (id: number) => number,
): void {
  it("keeps a replacement Highlight when Paste lands during the removal of a quoted post", async () => {
    const instance = current();
    const id = "1000000000000000190";
    const quoted = "1000000000000000080";
    const first = await stored(thread([], { id, text: "First edition." }), quoted);
    const opened = fetches(first.id);
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    let replaced = false;

    vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
      const rows = await batch(...args);

      if (!replaced && passageRead(args[0])) {
        replaced = true;

        const next = await stored(thread([], { id, text: "A new passage." }), null);

        assert.equal(next.id, first.id);
        await marked(next, "new passage");
      }

      return rows;
    });

    const result = await withdrawnQuote(instance, quoted);

    assert.ok(replaced);
    assert.equal(
      instance.database.rowCount(
        "highlights",
        "item_id = ? and exact = ?",
        first.id,
        "new passage",
      ),
      1,
    );
    assert.equal((await instance.detail(first.id)).postText, "A new passage.");
    assert.deepEqual(result, { kind: "applied", removed: 0, refreshed: 0 });
    assert.equal(fetches(first.id), opened);
  });
}
