import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it } from "vitest";
import { z } from "zod";

import type { SuppliedDigest } from "../src/core/contract/digest-schema.ts";
import { digestWithdrawn } from "../src/core/digest-state/digest-withdraw.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { guardHolds } from "../src/core/kernel/guards.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import { catalogOf, catalogReads, catalogVersion } from "../src/features/catalog/core/catalog.ts";
import { knownNames, placedDigest } from "../src/features/catalog/core/digest-placed.ts";
import { relatedAfterDigest } from "../src/features/related/core/related-after-digest.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";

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
  insert into digests (item_id, title, key_points, generation, created_at) values
    (1, 'One', '[]', 1, 1), (2, 'Two', '[]', 1, 1), (3, 'Three', '[]', 1, 1);
  insert into related_items (item_id, related_id, position, reason) values
    (1, 2, 0, 'r'), (2, 1, 0, 'r'), (2, 3, 1, 'r'), (3, 2, 0, 'r');
  insert into jobs (id, kind, item_id, state, next_attempt_at, attempts, stale_requeues) values
    (1, 'related_pick', 1, 'queued', 1, 0, 0), (2, 'related_pick', 2, 'queued', 1, 0, 0);
`;

async function inLibrary(run: (db: Database, rows: Rows) => Promise<void>, script = "") {
  using instance = instanceDatabase();
  const rows = databaseOf(instance.file);

  rows.script(LIBRARY + script);
  await run(instance.db, rows);
}

const Link = z.object({ from: z.number(), to: z.number() });

const links = (rows: Rows) =>
  rows
    .rows(Link, "select item_id as 'from', related_id as 'to' from related_items order by 1, 2")
    .map(({ from, to }) => `${String(from)} to ${String(to)}`);

const OTHERS = ["2 to 3", "3 to 2"];

const outdated = (rows: Rows) =>
  rows
    .rows(
      Link,
      "select item_id as 'from', related_id as 'to' from related_items where reason_outdated order by 1, 2",
    )
    .map(({ from, to }) => `${String(from)} to ${String(to)}`);

const PROVIDER = "insert into settings (id, provider) values (1, 'grok-bot');";

it.each([
  {
    name: "keeps them for another Digest of the same text, without their reasons, and asks for this Item only",
    generation: 1,
    title: "Another",
    left: ["1 to 2", "2 to 1", ...OTHERS],
    withoutReason: ["1 to 2", "2 to 1"],
    asked: 1,
  },
  {
    name: "keeps them with their reasons, and asks nothing, for a Digest that says the same",
    generation: 1,
    title: "One",
    left: ["1 to 2", "2 to 1", ...OTHERS],
    asked: 0,
  },
  {
    name: "drops both links and asks again once the text was replaced",
    generation: 2,
    title: "One",
    left: OTHERS,
    asked: 1,
  },
  {
    name: "drops both links and asks when the Item has no Digest yet",
    generation: 1,
    title: "One",
    script: "delete from digests where item_id = 1;",
    left: OTHERS,
    asked: 1,
  },
])(
  "Related Items after a new Digest: $name",
  ({ generation, title, left, withoutReason = [], asked, script = "" }) =>
    inLibrary(
      async (db, rows) => {
        const related = relatedAfterDigest(db, { itemId: 1, generation, title, keyPoints: [] });

        assert.ok((await commit(db, { related })) !== null);
        assert.deepEqual(links(rows), left.toSorted());
        assert.deepEqual(outdated(rows), withoutReason);
        assert.equal(rows.rowCount("jobs", "kind = 'related_pick' and item_id = 1"), asked);
        assert.equal(rows.rowCount("jobs", "kind = 'related_pick' and item_id <> 1"), 1);
      },
      PROVIDER + "delete from jobs where item_id = 1;" + script,
    ),
);

const DIGEST = {
  title: "Uno",
  topic: "cooking",
  tags: ["SQLITE", "Pasta"],
  keyPoints: [],
};

async function catalogIn(db: Database) {
  const catalog = catalogOf(await db.batch(catalogReads(db)));

  assert.equal(await guardHolds(db, sql`${catalogVersion(db)} = ${catalog.version}`), true);

  return catalog;
}

const placing = async (db: Database, digest: Readonly<SuppliedDigest>) =>
  placedDigest(db, digest, await knownNames(db, digest));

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
    const placed = await placing(db, DIGEST);

    assert.equal(placed.topicName, "Cooking");
    assert.deepEqual(placed.tagNames, ["SQLite", "Pasta"]);
    assert.ok((await commit(db, { placed: written(placed.writes(1)) })) !== null);
    assert.equal(rows.rowCount("items", "id = 1 and topic_id = 2"), 1);
    assert.equal(rows.rowCount("items", "topic_id = 1"), 2);
    assert.deepEqual(tagsOf(rows, 1), ["Pasta", "SQLite"]);
    assert.deepEqual(tagsOf(rows, 3), ["Backups"]);
    assert.equal(rows.rowCount("topics"), 2);
  }));

it("adds a new Topic to the catalog when it places a Digest under one", () =>
  inLibrary(async (db, rows) => {
    const before = await catalogIn(db);
    const placed = await placing(db, { ...DIGEST, topic: "Gardens", tags: ["SQLite"] });

    assert.ok((await commit(db, { placed: written(placed.writes(1)) })) !== null);
    assert.equal(rows.rowCount("topics", "key = 'gardens'"), 1);
    assert.notEqual((await catalogIn(db)).version, before.version);
  }));

it("no longer holds a placed Digest once a Tag got another stored name", () =>
  inLibrary(async (db, rows) => {
    const { current } = await placing(db, DIGEST);

    assert.equal(await guardHolds(db, current), true);
    rows.exec("update tags set name = 'Sqlite' where id = 1");
    assert.equal(await guardHolds(db, current), false);

    const again = await placing(db, DIGEST);

    assert.deepEqual(again.tagNames, ["Sqlite", "Pasta"]);
    assert.ok((await commit(db, { placed: written(again.writes(1)) }, again.current)) !== null);
    assert.deepEqual(tagsOf(rows, 1), ["Pasta", "Sqlite"]);
  }));

it("accepts an older catalog only for a Digest whose Topic and Tags are all in use", () =>
  inLibrary(async (db, rows) => {
    const { version } = await catalogIn(db);
    const known = await placing(db, { ...DIGEST, topic: "Databases", tags: ["SQLite", "Backups"] });
    const newTag = await placing(db, DIGEST);
    const newTopic = await placing(db, { ...DIGEST, topic: "Gardens", tags: ["SQLite"] });
    const held = (at: string) =>
      Promise.all([known, newTag, newTopic].map(({ knownAt }) => guardHolds(db, knownAt(at))));

    assert.deepEqual(await held(version), [true, true, true]);
    assert.deepEqual(await held(`${version}9`), [true, false, false]);
    rows.exec("delete from item_tags where tag_id = 2");
    assert.deepEqual(await held(`${version}9`), [false, false, false]);
  }));

it("offers only the names of Items, and keeps the version while names only swap places", () =>
  inLibrary(async (db, rows) => {
    rows.exec("update items set topic_id = 2 where id = 3");
    const before = await catalogIn(db);

    rows.exec("update items set topic_id = 2 where id = 2");
    const swapped = await catalogIn(db);

    rows.exec("update items set topic_id = 2 where id = 1");
    const emptied = await catalogIn(db);

    assert.deepEqual(before.topics, ["Databases", "Cooking"]);
    assert.deepEqual(swapped.topics, ["Cooking", "Databases"]);
    assert.equal(swapped.version, before.version);
    assert.deepEqual(emptied.topics, ["Cooking"]);
    assert.notEqual(emptied.version, before.version);
  }));

it("counts in the version only the names that a Digest can be told", () =>
  inLibrary(async (db, rows) => {
    rows.script(`
      insert into tags (key, name) with recursive n(i) as (select 1 union all select i + 1 from n where i < 700) select 'k' || i, 'k' || i from n;
      insert into item_tags (item_id, tag_id) select 3, id from tags where id > 2;`);
    const { version, tags } = await catalogIn(db);

    assert.ok(tags.length < 700);
    rows.exec("delete from item_tags where tag_id = 702");
    assert.equal((await catalogIn(db)).version, version);
    rows.exec("delete from item_tags where tag_id = 3");
    assert.notEqual((await catalogIn(db)).version, version);
  }));

const SENT = [{ id: 1, digest: 1 }];

it.each([
  { kind: "related_pick", context: { source: { id: 2, digest: 2 }, sent: SENT } },
  { kind: "tidy", context: { language: "en", items: 3, sent: SENT } },
])(
  "withdraws the Digest of one Item, and its words from a $kind task about another",
  ({ kind, context }) =>
    inLibrary(
      async (db, rows) => {
        assert.ok((await commit(db, { digest: digestWithdrawn(db, 1) })) !== null);
        assert.deepEqual(tagsOf(rows, 1), []);
        assert.deepEqual(tagsOf(rows, 2), ["SQLite"]);
        assert.equal(rows.rowCount("digests", "item_id = 1"), 0);
        assert.equal(rows.rowCount("digests"), 2);
        assert.equal(rows.rowCount("ai_tasks", "state = 'failed' and inputs = ''"), 1);
        assert.equal(rows.rowCount("ai_tasks", "context is not null"), 0);
        assert.equal(rows.rowCount("tidied_items", "item_id = 1"), 0);
        assert.equal(rows.rowCount("tidied_items"), 1);
      },
      `insert into ai_tasks (kind, item_id, job_id, inputs, context, input_revision, executor, deadline, state, purpose)
      values ('${kind}', 2, 2, 'The words of the Digest.', '${JSON.stringify(context)}', 1, 'grok-bot', 9e15, 'running', 'work');
    insert into tidyings (id, at, steps) values (1, 1, '{}');
    insert into tidied_items (tidying_id, item_id, digest_id, tag_ids) values (1, 1, 1, '[]'), (1, 2, 2, '[]');`,
    ),
);
