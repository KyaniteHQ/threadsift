import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { it } from "vitest";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import { items } from "../src/core/schema/schema.ts";
import { gaveUpFetch, rateLimitedFetch } from "../src/features/item/core/fetch-result.ts";
import { holdsNoContent } from "../src/features/item/core/holds-content.ts";
import { renamedAndFetching, renamedItem } from "../src/features/item/core/item-renamed.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { queuedNote, vaultOn } from "./reading-fixtures.ts";

const ADDRESS = "https://short.example/a";
const FULL = "https://www.reddit.com/r/sqlite/comments/abc123";

const TWO_ITEMS = `
  insert into items (id, source, kind, normalized_url, original_url, saved_at) values
    (1, 'other', 'link', '${ADDRESS}', '${ADDRESS}', 1),
    (2, 'other', 'link', 'https://short.example/b', 'https://short.example/b', 1);
`;

const CAPTURED = `insert into pending_pages (item_id, address, page) values (1, '${ADDRESS}', '{}'), (2, 'https://short.example/b', '{}');`;

const OPEN_JOBS = `
  insert into jobs (id, kind, item_id, address, state, next_attempt_at) values
    (1, 'fetch', 1, '${ADDRESS}', 'queued', 1), (2, 'digest', 1, null, 'queued', 1),
    (3, 'fetch', 2, 'https://short.example/b', 'queued', 1), (4, 'digest', 2, null, 'queued', 1);
  insert into supplied_digests (item_id, title, topic, tags, summary, key_points, kept_comments) values
    (1, 't', 't', '[]', 's', '[]', '[]'), (2, 't', 't', '[]', 's', '[]', '[]');
`;

async function withItems(
  script: string,
  run: (db: Database, database: ReturnType<typeof databaseOf>) => Promise<void>,
) {
  using instance = instanceDatabase();
  const database = databaseOf(instance.file);

  database.script(TWO_ITEMS + script);
  await run(instance.db, database);
}

const CONTENT = {
  "a post text": "update items set post_text = 'words' where id = 1;",
  "a post text in a file": "update items set post_text_key = 'items/1/post-1-1.md' where id = 1;",
  "a thread": `
    update items set source = 'reddit', kind = 'reddit-post' where id = 1;
    insert into threads (item_id, source, generation) values (1, 'reddit', 0);`,
  "a repository": "insert into github_repos (item_id, stars, topics) values (1, 1, '[]');",
  "a captured page": CAPTURED,
};

it.each(Object.entries(CONTENT))(
  "says an address holds content when its Item has %s",
  (_, script) =>
    withItems(script, async (db) => {
      assert.equal(await guardHolds(db, holdsNoContent(ADDRESS)), false);
    }),
);

it("says an address holds no content when it has no Item, or only another Item has content", () =>
  withItems("update items set post_text = 'words' where id = 2;", async (db) => {
    assert.equal(await guardHolds(db, holdsNoContent(ADDRESS)), true);
    assert.equal(await guardHolds(db, holdsNoContent(FULL)), true);
  }));

const Row = z.object({ id: z.number(), value: z.string().nullable() });

const outcome = (database: ReturnType<typeof databaseOf>) => ({
  reasons: database.rows(Row, "select id, reason as value from items order by id"),
  supplied: database.rows(Row, "select item_id as id, title as value from supplied_digests"),
  jobs: database.rows(Row, "select id, state as value from jobs order by id"),
});

const jobsWith = (states: Readonly<Record<number, string>>) =>
  [1, 2, 3, 4].map((id) => ({ id, value: states[id] ?? "queued" }));

it.each([
  {
    name: "drops the supplied Digest of an Item without a captured page when its fetch gives up",
    script: OPEN_JOBS,
    ended: (db: Database) => gaveUpFetch(db, 1, null),
    reason: "gave-up",
    supplied: [2],
    closed: {},
  },
  {
    name: "keeps the supplied Digest and closes the Digest job when a fetch with a captured page gives up",
    script: OPEN_JOBS + CAPTURED,
    ended: (db: Database) => gaveUpFetch(db, 1, null),
    reason: "gave-up",
    supplied: [1, 2],
    closed: { 2: "done" },
  },
  {
    name: "drops the supplied Digest and leaves the jobs when a fetch stays rate limited",
    script: OPEN_JOBS + CAPTURED,
    ended: (db: Database) => rateLimitedFetch(db, 1),
    reason: "rate-limited",
    supplied: [2],
    closed: {},
  },
])("$name", ({ script, ended, reason, supplied, closed }) =>
  withItems(script, async (db, database) => {
    assert.ok((await commit(db, { ended: written(ended(db)) })) !== null);
    assert.deepEqual(outcome(database), {
      reasons: [
        { id: 1, value: reason },
        { id: 2, value: null },
      ],
      supplied: supplied.map((id) => ({ id, value: "t" })),
      jobs: jobsWith(closed),
    });
  }),
);

const LINK = { normalizedUrl: FULL, source: "reddit", kind: "reddit-post" } as const;

const opened = (database: ReturnType<typeof databaseOf>) =>
  database.rows(
    Row,
    "select id, address as value from jobs where kind = 'fetch' and state = 'queued'",
  );

it.each([
  { name: "opens a fetch for an Item that has none yet", fetched: null, opens: 1, link: LINK },
  {
    name: "opens no fetch for an Item that a fetch settled",
    fetched: "timeout",
    opens: 0,
    link: LINK,
  },
  {
    name: "queues no Vault note when only the address changes",
    fetched: null,
    opens: 1,
    link: { ...LINK, source: "other", kind: "link" } as const,
  },
])("gives an Item its real address, stops its reads and $name", ({ fetched, opens, link }) =>
  withItems(OPEN_JOBS + CAPTURED, async (db, database) => {
    await vaultOn(db);
    database.exec("update items set fetch_result = ? where id = 1", fetched);

    const change = renamedAndFetching(db, eq(items.id, 1), link, { address: FULL, now: 1 });

    assert.ok((await commit(db, { change })) !== null);
    assert.deepEqual(
      database.rows(Row, "select id, normalized_url as value from items order by id"),
      [
        { id: 1, value: FULL },
        { id: 2, value: "https://short.example/b" },
      ],
    );
    assert.deepEqual(opened(database), [
      { id: 3, value: "https://short.example/b" },
      ...(opens === 1 ? [{ id: 5, value: FULL }] : []),
    ]);
    assert.equal(database.rowCount("pending_pages", "item_id = 1"), 0);
    assert.equal(database.rowCount("pending_pages", "item_id = 2"), 1);
    assert.equal(await queuedNote(db, 1), link.source === "reddit" ? 1 : 0);
    assert.equal(await queuedNote(db, 2), 0);
  }),
);

it("gives an Item its real address and only stops its reads", () =>
  withItems(OPEN_JOBS + CAPTURED, async (db, database) => {
    const renamed = renamedItem(db, sql`${items.id} = 1`, LINK);

    assert.ok((await commit(db, { renamed: written(renamed) })) !== null);
    assert.deepEqual(opened(database), [{ id: 3, value: "https://short.example/b" }]);
    assert.equal(
      database.rowCount("items", "id = 1 and normalized_url = ? and source = 'reddit'", FULL),
      1,
    );
    assert.equal(database.rowCount("pending_pages", "item_id = 1"), 0);
  }));
