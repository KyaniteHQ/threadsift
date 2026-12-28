import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteInsertBase, SQLiteSelectBase } from "drizzle-orm/sqlite-core";
import { it, vi } from "vitest";

import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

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

async function racedInstance() {
  let race: (() => Promise<void>) | null = null;
  const instance = await Instance.start({
    secretKey: SECRET_KEY,
    wrapDatabase: (db) => {
      const batch = db.batch.bind(db);

      vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
        const first = race;

        if (first !== null && publishes(args[0])) {
          race = null;
          await first();
        }

        return batch(...args);
      });

      return db;
    },
  });

  return {
    instance,
    beforePublishing: (run: () => Promise<void>) => {
      race = run;
    },
    raced: () => race === null,
  };
}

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
    const { instance, beforePublishing, raced } = await racedInstance();

    try {
      await instance.setUp();
      beforePublishing(() => remove(instance));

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
      assert.ok(raced());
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

it("does not look again for a left-out quoted post that was removed between the read and the write of a newer Digest", async () => {
  const { instance, beforePublishing, raced } = await racedInstance();

  try {
    await instance.setUp();

    const { saved } = xClient(instance);
    const own = "The own words of the post.";
    const quoted = String(POST - 1n);
    const value = thread([], { id: String(POST), text: own });
    const quote = {
      id: quoted,
      author: "carol",
      text: "Quoted.",
      postedAt: "2026-03-04T08:00:00Z",
    };
    const paste = {
      url: `https://x.com/someone/status/${String(POST)}`,
      content: JSON.stringify(value),
      digest: { ...DIGEST, keptComments: [] },
    };
    const { id } = await saved({
      ...paste,
      content: JSON.stringify({ ...value, post: { ...value.post, quoted: [quote] } }),
    });
    const rows = () => instance.database.rowCount("digest_x_posts");

    await instance.settledItem(id);
    await marked(instance, id, (await instance.detail(id)).postText ?? "", "own words");
    await saved(paste);
    await instance.settledItem(id);
    assert.equal(rows(), 1);

    beforePublishing(async () => {
      await appliedUnderLease(instance, [{ id: quoted, action: "delete" }], Date.now());
      assert.equal(rows(), 0);
      assert.equal(instance.database.rowCount("digests"), 1);
    });
    await saved(paste);
    await instance.settledItem(id);

    assert.ok(raced());
    assert.equal(instance.database.rowCount("digests"), 1);
    assert.equal(rows(), 0);
    assert.equal(instance.database.rowCount("highlights", "status = 'attached'"), 1);
  } finally {
    await instance.close();
  }
});

const readsWith = (start: string) => (queries: Queries) =>
  queries.some((query) => is(query, SQLiteSelectBase) && query.toSQL().sql.includes(start));

const REPLIES_READ = readsWith('select distinct "id", "body", "kept" from "thread_comments"');

const PASSAGES_READ = readsWith('"digests"."generation" < "items"."generation"');

const OLDER = reply(POST + 1n, POST, { author: "someone", text: "The older answer." });

const NEWER = reply(POST + 2n, POST, { author: "someone", text: "Words that X removed." });

const FOLLOWS = { reads: REPLIES_READ, replies: [NEWER, reply(POST + 3n, POST)], inText: 1 };

const ANSWERS = {
  reads: PASSAGES_READ,
  replies: [OLDER, NEWER, reply(POST + 3n, POST)],
  inText: 0,
};

it.each([
  { name: "became an Author thread follow-up", refreshes: [FOLLOWS] },
  { name: "became a follow-up and then a reply again", refreshes: [FOLLOWS, ANSWERS] },
])(
  "removes and counts once a reply with a Highlight that $name after the Daily check had planned its removal",
  async ({ refreshes }) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();

      const { saved } = xClient(instance);
      const paste = async (replies: ReadonlyArray<typeof OLDER>, keptComments: Array<string>) => {
        const { id } = await saved({
          url: `https://x.com/someone/status/${String(POST)}`,
          content: JSON.stringify(thread(replies, { id: String(POST), text: "The first post." })),
          digest: { ...DIGEST, keptComments },
        });

        await instance.settledItem(id);

        return id;
      };
      const id = await paste([OLDER, NEWER], [GONE]);
      const { highlights } = await instance.detail(id);
      const answer = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
        target: { kind: "comment", commentId: GONE },
        revision: highlights.revisions.comments,
        selector: selectorIn("Words that X removed.", "that X"),
      });

      assert.equal(answer.status, 201, answer.body);

      const { db } = instance.core;
      const batch = db.batch.bind(db);
      const due = [...refreshes];

      vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
        const [next] = due;

        if (next?.reads(args[0]) === true) {
          due.shift();
          await paste(next.replies, next.inText === 1 ? [] : [GONE]);
          assert.equal(instance.database.rowCount("x_posts", "id = ?", GONE), next.inText);
          assert.equal(
            instance.database.rowCount("thread_comments", "id = ?", GONE),
            1 - next.inText,
          );
        }

        return batch(...args);
      });

      const result = await appliedUnderLease(
        instance,
        [{ id: GONE, action: "delete" }],
        Date.now(),
      );
      const { postText } = await instance.detail(id);

      assert.deepEqual(due, []);
      assert.deepEqual(result, { kind: "applied", removed: 1, refreshed: 0 });
      assert.equal(instance.database.rowCount("x_posts", "id = ?", GONE), 0);
      assert.equal(instance.database.rowCount("thread_comments", "id = ?", GONE), 0);
      assert.equal(instance.database.rowCount("highlights", "comment_id = ?", GONE), 0);
      assert.ok(postText !== null);
      assert.doesNotMatch(postText, /Words that X removed/u);
    } finally {
      await instance.close();
    }
  },
);
