import assert from "node:assert/strict";
import { it } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";

import type { Instance } from "./instance.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { thread } from "./x-thread-fixtures.ts";
import { HOLD_LIBRARY, RELEASE_LIBRARY } from "./x-withdraw-fixtures.ts";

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
  (
    [
      "two conflicts",
      "a Restore hold",
      "replacement before a cut",
      "replacement before a refresh",
    ] as const
  ).forEach((event, index) => {
    it(`yields after ${event} and can withdraw the quote later`, async (t) => {
      const instance = current();
      const id = `100000000000000027${String(index)}`;
      const quoted = `100000000000000026${String(index)}`;
      const first = await stored(thread([], { id, text: "First edition." }), quoted);
      const opened = fetches(first.id);
      const { database } = instance;
      const { db } = instance.core;
      const batch = db.batch.bind(db);
      let reads = 0;

      const revision = () =>
        database.count("select revision as n from item_revisions where item_id = ?", first.id);
      const before = revision();
      const library = database.libraryName();
      const cut = event === "replacement before a cut";
      if (!cut) {
        database.exec(
          "update x_posts set start = null, length = null where item_id = ? and role = 'quoted'",
          first.id,
        );
      }
      const wrapper = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
        if (!passageRead(args[0])) return batch(...args);

        reads += 1;
        if (event === "a Restore hold") {
          database.exec(HOLD_LIBRARY);
          database.exec(
            "update x_posts set id = ? where item_id = ? and role = 'quoted'",
            "1000000000000000250",
            first.id,
          );
        }

        const rows = await batch(...args);

        if (event.startsWith("replacement")) {
          database.exec("update database_identity set value = ?", crypto.randomUUID());
        }
        if (event === "two conflicts" && reads <= 2) {
          database.exec("update items set title = ? where id = ?", String(reads), first.id);
        }

        return rows;
      });

      const run = startedRun(instance);

      try {
        const answer = await appliedUnderLease(
          instance,
          [{ id: quoted, action: "delete" }],
          Date.now(),
          null,
          run,
        );

        assert.deepEqual(answer, { kind: "held" });
        assert.deepEqual(run.counts(), { removed: 0, refreshed: 0 });
        assert.equal(reads, event === "two conflicts" ? 2 : 1);
        if (event.startsWith("replacement")) {
          assert.equal(revision(), before);
          assert.equal((await instance.detail(first.id)).postText, first.postText);
        }
        assert.equal(fetches(first.id), opened);
        assert.equal(database.rowCount("x_posts", "item_id = ? and role = 'quoted'", first.id), 1);
      } finally {
        wrapper.mock.restore();
        run.end();
        if (event.startsWith("replacement")) {
          database.exec("update database_identity set value = ?", library);
        }
        if (event === "a Restore hold") {
          database.exec(
            "update x_posts set id = ? where item_id = ? and role = 'quoted'",
            quoted,
            first.id,
          );
          database.exec(RELEASE_LIBRARY);
        }
      }

      assert.deepEqual(await withdrawnQuote(instance, quoted), {
        kind: "applied",
        removed: 1,
        refreshed: cut ? 0 : 1,
      });
      assert.equal(fetches(first.id), opened + (cut ? 0 : 1));
    });
  });

  (["before withdrawal", "during a cut", "during a refresh", "at retry expiry"] as const).forEach(
    (order, index) => {
      it(`keeps a replacement Highlight when Paste lands ${order}`, async (t) => {
        const instance = current();
        const id = `100000000000000019${String(index)}`;
        const quoted = `100000000000000008${String(index)}`;
        const first = await stored(thread([], { id, text: "First edition." }), quoted);
        const opened = fetches(first.id);
        const replace = async () => {
          const next = await stored(thread([], { id, text: "A new passage." }), null);

          assert.equal(next.id, first.id);
          await marked(next, "new passage");
        };

        if (order !== "during a cut") {
          instance.database.exec(
            "update x_posts set start = null, length = null where item_id = ? and role = 'quoted'",
            first.id,
          );
        }

        if (order === "before withdrawal") await replace();

        const { db } = instance.core;
        const batch = db.batch.bind(db);
        let replaced = order === "before withdrawal";

        t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
          const rows = await batch(...args);

          if (!replaced && passageRead(args[0])) {
            replaced = true;
            await replace();
          }

          return rows;
        });

        if (order === "at retry expiry") {
          const expired = await appliedUnderLease(
            instance,
            [{ id: quoted, action: "delete" }],
            Date.now(),
            null,
            null,
            Date.now() - 1,
          );

          assert.deepEqual(expired, { kind: "held" });
          assert.ok(replaced);
          assert.equal(fetches(first.id), opened);
        }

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
    },
  );
}
