import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { digestWithdrawn } from "../src/core/digest-state/digest-withdraw.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import { relatedAfterDigest } from "../src/features/related/core/related-after-digest.ts";
import { placedDigest } from "../src/features/wiki/core/digest-placed.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { queuedNote, vaultOn } from "./reading-fixtures.ts";

type Rows = ReturnType<typeof databaseOf>;

const LIBRARY = `
  insert into items (id, source, kind, normalized_url, original_url, saved_at, generation) values
    (1, 'other', 'link', 'https://a.example/1', 'https://a.example/1', 1, 1),
    (2, 'other', 'link', 'https://a.example/2', 'https://a.example/2', 1, 1),
    (3, 'other', 'link', 'https://a.example/3', 'https://a.example/3', 1, 1);
  insert into topics (id, key, name) values (1, 'databases', 'Databases'), (2, 'cooking', 'Cooking');
  insert into tags (id, key, name) values (1, 'sqlite', 'SQLite'), (2, 'backups', 'Backups');
  update items set topic_id = 1;
  insert into item_tags (item_id, tag_id) values (1, 1), (2, 1), (3, 2);
  insert into digests (item_id, title, summary, key_points, generation, created_at) values
    (1, 'One', 'First.', '[]', 1, 1), (2, 'Two', 'Second.', '[]', 1, 1), (3, 'Three', 'Third.', '[]', 1, 1);
  insert into related_items (item_id, related_id, position, reason) values
    (1, 2, 0, 'r'), (2, 1, 0, 'r'), (2, 3, 1, 'r'), (3, 2, 0, 'r');
  insert into jobs (id, kind, item_id, state, next_attempt_at, single_call) values
    (1, 'related_pick', 1, 'queued', 1, 'unspent'), (2, 'related_pick', 2, 'queued', 1, 'unspent');
  insert into topic_pages (topic_id, overview, revision, built_from, updated_at) values
    (1, 'About databases.', 1, '[{"item":1,"digest":1}]', 1);
`;

async function inLibrary(run: (db: Database, rows: Rows) => Promise<void>, script = "") {
  using instance = instanceDatabase();
  const rows = databaseOf(instance.file);

  rows.script(LIBRARY + script);
  await vaultOn(instance.db);
  await run(instance.db, rows);
}

const Link = z.object({ from: z.number(), to: z.number() });

const links = (rows: Rows) =>
  rows
    .rows(Link, "select item_id as 'from', related_id as 'to' from related_items order by 1, 2")
    .map(({ from, to }) => `${String(from)} to ${String(to)}`);

const SAME = {
  itemId: 1,
  generation: 1,
  title: "One",
  summary: "First.",
  topicKey: "databases",
  tagKeys: '["sqlite"]',
};

const OTHERS = ["2 to 3", "3 to 2"];

it.each([
  {
    name: "keeps both links when nothing changed",
    now: SAME,
    left: ["1 to 2", "2 to 1", ...OTHERS],
  },
  { name: "drops both links for another title", now: { ...SAME, title: "Uno" }, left: OTHERS },
  { name: "drops both links for another summary", now: { ...SAME, summary: "New." }, left: OTHERS },
  {
    name: "drops both links for another Topic",
    now: { ...SAME, topicKey: "cooking" },
    left: OTHERS,
  },
  {
    name: "drops only the Item's own links for an added Tag",
    now: { ...SAME, tagKeys: '["sqlite","backups"]' },
    left: ["2 to 1", ...OTHERS],
  },
  {
    name: "drops only the Item's own links for a removed Tag",
    now: { ...SAME, tagKeys: "[]" },
    left: ["2 to 1", ...OTHERS],
  },
  {
    name: "drops only the links to the Item when its text was replaced and the Digest says the same",
    now: { ...SAME, generation: 2 },
    left: ["1 to 2", ...OTHERS],
  },
  {
    name: "drops both links when the Item has no Digest yet",
    now: SAME,
    script: "delete from digests where item_id = 1;",
    left: OTHERS,
  },
])("Related Items after a new Digest: $name", ({ now, left, script }) =>
  inLibrary(async (db, rows) => {
    assert.ok((await commit(db, { related: written(relatedAfterDigest(db, now)) })) !== null);
    assert.deepEqual(links(rows), left.toSorted());
    assert.equal(await queuedNote(db, 2), left.includes("2 to 1") ? 0 : 1);
    assert.equal(await queuedNote(db, 3), 0);
    assert.equal(rows.rowCount("jobs", "id = 1 and state = 'done'"), 1);
    assert.equal(rows.rowCount("jobs", "id = 2 and state = 'queued'"), 1);
  }, script),
);

it("leaves a pick of Related Items open that no model call belongs to", () =>
  inLibrary(async (db, rows) => {
    assert.ok((await commit(db, { related: written(relatedAfterDigest(db, SAME)) })) !== null);
    assert.equal(rows.rowCount("jobs", "id = 1 and state = 'queued'"), 1);
  }, "update jobs set single_call = null where id = 1;"));

const DIGEST = {
  title: "Uno",
  topic: "cooking",
  tags: ["SQLITE", "Pasta"],
  summary: "New.",
  keyPoints: [],
};

const Entry = z.object({
  action: z.string(),
  topic: z.string().nullable(),
  tags: z.string().nullable(),
});
const Named = z.object({ name: z.string() });

const tagsOf = (rows: Rows, itemId: number) =>
  rows
    .rows(
      Named,
      "select name from tags join item_tags on tag_id = tags.id where item_id = ? order by name",
      itemId,
    )
    .map(({ name }) => name);

it("places a Digest under a known Topic, with the stored names of known Tags, and leaves the old Topic", () =>
  inLibrary(async (db, rows) => {
    const placed = await placedDigest(db, DIGEST);

    assert.deepEqual(placed.tagNames, ["SQLite", "Pasta"]);
    assert.ok((await commit(db, { placed: written(placed.writes(1, "Uno")) })) !== null);
    assert.equal(rows.rowCount("items", "id = 1 and topic_id = 2"), 1);
    assert.equal(rows.rowCount("items", "topic_id = 1"), 2);
    assert.deepEqual(tagsOf(rows, 1), ["Pasta", "SQLite"]);
    assert.deepEqual(tagsOf(rows, 3), ["Backups"]);
    assert.equal(rows.rowCount("topics"), 2);
    assert.equal(rows.rowCount("topic_pages", "topic_id = 1 and overview is null"), 1);
    assert.deepEqual(rows.rows(Entry, "select action, topic, tags from log_entries"), [
      { action: "digest", topic: "Cooking", tags: '["SQLite","Pasta"]' },
    ]);
    assert.equal(rows.rowCount("mirror_notes", "kind = 'topic' and subject_key in (1, 2)"), 2);
  }));

it("adds a new Topic to the log and the catalog when it places a Digest under one", () =>
  inLibrary(async (db, rows) => {
    const before = rows.catalogVersion();
    const placed = await placedDigest(db, { ...DIGEST, topic: "Gardens", tags: ["SQLite"] });

    assert.ok((await commit(db, { placed: written(placed.writes(1, "Uno")) })) !== null);
    assert.equal(rows.rowCount("topics", "key = 'gardens'"), 1);
    assert.equal(rows.catalogVersion(), before + 1);
    assert.deepEqual(
      rows
        .rows(Entry, "select action, topic, tags from log_entries order by id")
        .map(({ topic }) => topic),
      ["Gardens", "Gardens"],
    );
  }));

it("makes the catalog a newer one for a new Tag, and leaves it for a known one", () =>
  inLibrary(async (db, rows) => {
    const before = rows.catalogVersion();
    const placing = async (tags: ReadonlyArray<string>) => {
      const placed = await placedDigest(db, { ...DIGEST, tags });

      assert.ok((await commit(db, { placed: written(placed.writes(1, "Uno")) })) !== null);

      return rows.catalogVersion() - before;
    };

    assert.deepEqual([await placing(["SQLite"]), await placing(["SQLite", "Pasta"])], [0, 1]);
  }));

it.each([
  { name: "a Tag got another stored name", script: "update tags set name = 'Sqlite' where id = 1" },
  {
    name: "one of its Tags was merged away",
    script:
      "insert into pins (kind, from_key, from_name, into_tag_id, created_at) values ('tag-merge', 'pasta', 'Pasta', 2, 1)",
  },
])("no longer holds a placed Digest once $name", ({ script }) =>
  inLibrary(async (db, rows) => {
    const { current } = await placedDigest(db, DIGEST);

    assert.equal(await guardHolds(db, current), true);
    rows.exec(script);
    assert.equal(await guardHolds(db, current), false);
  }),
);

it("accepts an older catalog only for a Digest whose Topic and Tags are all known", () =>
  inLibrary(async (db, rows) => {
    const version = rows.catalogVersion();
    const known = await placedDigest(db, { ...DIGEST, tags: ["SQLite", "Backups"] });
    const newTag = await placedDigest(db, DIGEST);
    const newTopic = await placedDigest(db, { ...DIGEST, topic: "Gardens", tags: ["SQLite"] });
    const held = (at: number) =>
      Promise.all([known, newTag, newTopic].map(({ knownAt }) => guardHolds(db, knownAt(at))));

    assert.deepEqual(await held(version), [true, true, true]);
    assert.deepEqual(await held(version + 1), [true, false, false]);
  }));

const SENT = JSON.stringify({ items: [1, 2].map((id) => ({ id, title: "t", summary: "s" })) });

it("withdraws the Digest of one Item, and its words from the texts sent for another", () =>
  inLibrary(
    async (db, rows) => {
      assert.ok((await commit(db, { digest: digestWithdrawn(db, 1) })) !== null);
      assert.deepEqual(tagsOf(rows, 1), []);
      assert.deepEqual(tagsOf(rows, 2), ["SQLite"]);
      assert.equal(rows.rowCount("digests", "item_id = 1"), 0);
      assert.equal(rows.rowCount("digests"), 2);
      assert.deepEqual(
        rows.rows(
          z.object({ inputs: z.string(), context: z.string() }),
          "select inputs, context from ai_tasks",
        ),
        [
          {
            inputs: '{"items":[{"id":1},{"id":2,"title":"t","summary":"s"}]}',
            context: '{"items":[{"id":1},{"id":2,"title":"t","summary":"s"}]}',
          },
        ],
      );
    },
    `insert into ai_tasks (kind, item_id, job_id, inputs, context, input_revision, executor, attempts, deadline, state)
      values ('related_pick', 2, 2, '${SENT}', '${SENT}', 1, 'grok-bot', 1, 9e15, 'running');`,
  ));
