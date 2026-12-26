import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";
import { it, vi } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const POST = 1_000_000_000_000_050_000n;
const KEPT = String(POST + 1n);
const GONE = String(POST + 2n);
const NEVER = String(POST + 3n);
const WORDS = "Withdrawn words of dave.";

type Queries = Parameters<Instance["core"]["db"]["batch"]>[0];

const publishes = (queries: Queries) =>
  queries.some(
    (query) => is(query, SQLiteInsertBase) && query.toSQL().sql.startsWith('insert into "digests"'),
  );

it.each([
  {
    name: "by the Daily check",
    remove: async (instance: Instance) => {
      await appliedUnderLease(instance, [{ id: GONE, action: "delete" }], Date.now());
    },
    digests: 0,
  },
  {
    name: "by anything else that leaves the supplied Digest",
    remove: (instance: Instance) => {
      instance.database.exec("delete from thread_comments where id = ?", GONE);

      return Promise.resolve();
    },
    digests: 1,
  },
])(
  "publishes no supplied Digest with the words of a reply that was removed $name between its read and its write",
  async ({ remove, digests }) => {
    let removal: (() => Promise<void>) | null = null;
    const instance = await Instance.start({
      secretKey: SECRET_KEY,
      wrapDatabase: (db) => {
        const batch = db.batch.bind(db);

        vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
          const first = removal;

          if (first !== null && publishes(args[0])) {
            removal = null;
            await first();
          }

          return batch(...args);
        });

        return db;
      },
    });

    try {
      await instance.setUp();
      removal = () => remove(instance);

      const { id } = await xClient(instance).saved({
        url: `https://x.com/someone/status/${String(POST)}`,
        content: JSON.stringify(
          thread(
            [
              reply(POST + 1n, POST, { text: "The kept words of bob." }),
              reply(POST + 2n, POST, { author: "dave", text: WORDS }),
            ],
            { id: String(POST) },
          ),
        ),
        digest: { ...DIGEST, keptComments: [KEPT, GONE, NEVER] },
      });

      await instance.settledItem(id);
      assert.equal(removal, null);
      assert.equal(instance.database.rowCount("search_parts", "body = ?", WORDS), 0);
      assert.equal(instance.database.rowCount("thread_comments", "id = ?", GONE), 0);
      assert.equal(instance.database.rowCount("digests"), digests);
      assert.equal(instance.database.rowCount("supplied_digests"), 0);
      assert.equal(
        instance.database.rowCount("thread_comments", "id = ? and kept = 1", KEPT),
        digests,
      );
      assert.equal(
        instance.database.rowCount("jobs", "kind = 'digest' and state in ('queued', 'running')"),
        0,
      );
    } finally {
      await instance.close();
    }
  },
);
