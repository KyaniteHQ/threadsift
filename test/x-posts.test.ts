import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { projectText } from "../src/core/contract/text-projection.ts";
import { restoredHighlightsAnchored } from "../src/features/item/core/highlight-restored.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { passageRaces, withdrawnQuote } from "./x-passage-race.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";
import { itemRows } from "./x-withdraw-fixtures.ts";

const POSTED = "2026-03-04T08:00:00Z";

const NOT_CONFIRMED = "Author follow-up posts that X did not confirm were not saved.";

const headerOf = (quoted: string) =>
  `> [@carol \u00B7 2026-03-04 08:00 UTC](https://x.com/carol/status/${quoted})`;

const PostRow = z.object({
  id: z.string(),
  role: z.string(),
  start: z.number().nullable(),
  length: z.number().nullable(),
});

describe("the posts of an X Item are placed in its post text, and one that X reports gone leaves the rest of the Item", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const stored = async (value: ReturnType<typeof thread>, quoted: string | null, words = "q") => {
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${value.post.id}`,
      content: JSON.stringify({
        ...value,
        post: {
          ...value.post,
          quoted:
            quoted === null ? [] : [{ id: quoted, author: "carol", text: words, postedAt: POSTED }],
        },
      }),
      digest: { ...DIGEST, keptComments: [] },
    });

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };

  const marked = async (
    detail: Awaited<ReturnType<typeof stored>>,
    passage: string,
    comment: Readonly<{ id: string; text: string }> | null = null,
    from = 0,
  ) => {
    const { post, comments } = detail.highlights.revisions;
    const answer = await instance.send("POST", `/api/items/${String(detail.id)}/highlights`, {
      target: comment === null ? { kind: "post" } : { kind: "comment", commentId: comment.id },
      revision: comment === null ? post : comments,
      selector: selectorIn(projectText(comment?.text ?? detail.postText ?? ""), passage, from),
    });

    assert.equal(answer.status, 201, answer.body);
  };

  const gone = (id: string) => withdrawnQuote(instance, id);

  const fetches = (itemId: number) =>
    instance.database.rowCount("jobs", "kind = 'fetch' and item_id = ?", itemId);

  const placed = (itemId: number, text: string) =>
    instance.database
      .rows(
        PostRow,
        "select id, role, start, length from x_posts where item_id = ? order by position",
        itemId,
      )
      .map(({ id, role, start, length }) => [
        id,
        role,
        Array.from(text)
          .slice(start ?? 0, (start ?? 0) + (length ?? 0))
          .join(""),
      ]);

  it("keeps the post's own words, the Highlights outside the quoted post, the reply and the follow-up, and opens no fetch, when X reports the quoted post gone", async () => {
    const id = "1000000000000000131";
    const quoted = "1000000000000000092";
    const own = "The post's own words, which X still shows.";
    const followUp = "A follow-up by the author, which X still shows.";
    const words = "The quoted words, which X withdrew.";
    const first = await stored(
      thread(
        [
          reply(BigInt(id) + 1n, id, { author: "someone", text: followUp }),
          reply(BigInt(id) + 2n, id),
        ],
        { id, text: own },
      ),
      quoted,
      words,
    );
    const opened = fetches(first.id);

    assert.equal(first.postText, `${own}\n\n${headerOf(quoted)}\n>\n> ${words}\n\n${followUp}`);
    await marked(first, "own words");
    await marked(first, "quoted words");
    await marked(first, "A follow-up by the author");
    instance.database.exec(
      "update items set reading_progress = 100, read_to_end = 1 where id = ?",
      first.id,
    );
    assert.deepEqual(await gone(quoted), { kind: "applied", removed: 1, refreshed: 0 });

    const cut = await instance.detail(first.id);
    const text = `${own}\n\n> Quoted posts were not saved.\n\n${followUp}`;

    assert.equal(cut.postText, text);
    assert.deepEqual(cut.quoteChain, []);
    assert.deepEqual(placed(first.id, text), [
      [id, "post", own],
      [String(BigInt(id) + 1n), "follow-up", followUp],
    ]);
    assert.deepEqual(
      cut.highlights.items.map(({ selector: { exact, prefix, suffix }, status }) => [
        { exact, prefix, suffix },
        status,
      ]),
      ["own words", "A follow-up by the author"].map((passage) => {
        const { exact, prefix, suffix } = selectorIn(projectText(text), passage);

        return [{ exact, prefix, suffix }, "attached"];
      }),
    );
    assert.deepEqual([cut.digest, cut.xNote], [null, null]);
    assert.equal(instance.database.rowCount("thread_comments", "item_id = ?", first.id), 1);
    assert.equal(fetches(first.id), opened);
    assert.equal(
      instance.database.rowCount(
        "items",
        "id = ? and reading_progress is null and read_to_end = 0",
        first.id,
      ),
      1,
    );
  });

  it.each([
    {
      name: "and the record of one that was not saved in it",
      at: 141n,
      photosOf: (photo: string) => `${photo}\n\nA photo was not saved.`,
      failedLeft: 0,
    },
    {
      name: "and keeps the record of one that another post holds",
      at: 143n,
      photosOf: (photo: string) => photo,
      failedLeft: 1,
    },
  ])("deletes the stored photo of a quoted post that X reports gone, $name", async (photos) => {
    const { at, photosOf, failedLeft } = photos;
    const id = String(1_000_000_000_000_000_000n + at);
    const quoted = String(999_999_999_999_999_000n + at);
    const value = thread([], { id, text: "A post that quotes a photo." });
    const { id: itemId } = await stored(value, null);
    const key = `items/${String(itemId)}/img-1-1-0.png`;

    const photo = `![a photo](/api/files/${key})`;

    await stored(value, quoted, photosOf(photo));
    await instance.core.files.put(key, new TextEncoder().encode("photo"));
    instance.database.exec(
      "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', 'https://pbs.twimg.com/media/quoted.png', 0, 'stored', ?, 'image/png', 5)",
      itemId,
      key,
    );
    instance.database.exec(
      "insert into media (item_id, kind, role, source_url, position, outcome, reason) values (?, 'image', 'photo', 'https://pbs.twimg.com/media/failed.png', 1, 'failed', 'too-large')",
      itemId,
    );
    assert.deepEqual(await gone(quoted), { kind: "applied", removed: 1, refreshed: 0 });

    assert.equal(instance.database.rowCount("media", "item_id = ?", itemId), failedLeft);
    assert.deepEqual(
      (await instance.core.files.list(`items/${String(itemId)}/`, null, 10)).keys,
      [],
    );
  });

  it.each([
    {
      name: "only the one of the quoted post when each has its line",
      at: 1n,
      words: 'The line "A photo was not saved." is quoted here.\n\nA photo was not saved.',
      left: ["own"],
    },
    {
      name: "only the one of the quoted post when its photo stood inside a sentence",
      at: 2n,
      words: "See A photo was not saved. here.",
      left: ["own"],
    },
    {
      name: "every one when a line without a record hides whose they are",
      at: 3n,
      words: "Quoted words.\n\nA photo was not saved.\n\nA photo was not saved.",
      left: [],
    },
  ])(
    "deletes, of two records of photos that were not saved, $name, when X reports the quoted post gone",
    async ({ at, words, left }) => {
      const id = String(1_000_000_000_000_000_270n + at);
      const quoted = String(999_999_999_999_999_270n + at);
      const { id: itemId } = await stored(
        thread([], { id, text: "Its own words.\n\nA photo was not saved." }),
        quoted,
        words,
      );

      instance.database.exec(
        "insert into media (item_id, kind, role, source_url, position, outcome, reason) values (?, 'image', 'photo', 'https://pbs.twimg.com/media/quoted.png', 1, 'failed', 'too-large'), (?, 'image', 'photo', 'https://pbs.twimg.com/media/own.png', 0, 'failed', 'too-large')",
        itemId,
        itemId,
      );
      await gone(quoted);

      assert.deepEqual(
        instance.database
          .rows(
            z.object({ url: z.string() }),
            "select source_url as url from media where item_id = ?",
            itemId,
          )
          .map(({ url }) => url),
        left.map((name) => `https://pbs.twimg.com/media/${name}.png`),
      );
    },
  );

  it("removes once, and finishes, an Item that a Restore gave the facts of a repository", async () => {
    const id = "1000000000000000291";
    const { id: itemId } = await stored(thread([], { id, text: "A post." }), null);

    instance.database.exec(
      "insert into github_repos (item_id, stars, topics) values (?, 1, '[]')",
      itemId,
    );
    assert.deepEqual(await gone(id), { kind: "applied", removed: 1, refreshed: 0 });
    assert.equal((await instance.detail(itemId)).postText, null);
  });

  it("attaches a Highlight of a whole post again when a longer post holds its words", async () => {
    const id = "1000000000000000281";
    const words = thread([], { id, text: "Every word of a short post." });
    const first = await stored(words, null);
    const status = async () =>
      (await instance.detail(first.id)).highlights.items.map((highlight) => highlight.status);

    await marked(first, "Every word of a short post.");
    await stored(thread([], { id, text: "Something else." }), null);
    assert.deepEqual(await status(), ["unattached"]);
    await stored(thread([], { id, text: "Every word of a short post. Here is an update." }), null);
    assert.deepEqual(await status(), ["attached"]);
  });

  it("keeps the Highlight of a footnote, and leaves no gone words beside a Highlight that lost its place", async () => {
    const id = "1000000000000000261";
    const own = "Its own words.[^a] See [the guide][g].\n\n[^a]: Its own note.";
    const gonePart = reply(BigInt(id) + 1n, id, {
      author: "someone",
      text: "Gone words.\n\n[g]: https://example.com/guide",
    });
    const twin = reply(BigInt(id) + 2n, BigInt(id) + 1n, {
      author: "someone",
      text: "See the guide, says the last part.",
    });
    const first = await stored(thread([gonePart, twin], { id, text: own }), null);

    for (const words of ["own words", "See the guide", "own note"]) await marked(first, words);

    instance.database.exec(
      "update highlights set suffix = 'Gone words.' where item_id = ?",
      first.id,
    );
    assert.deepEqual(await gone(gonePart.id), { kind: "applied", removed: 1, refreshed: 0 });

    const { postText, highlights } = await instance.detail(first.id);

    assert.match(postText ?? "", /Its own note\./u);
    assert.deepEqual(
      highlights.items.map(({ selector, status }) => [selector.exact, status]),
      [
        ["own words", "attached"],
        ["See the guide", "unattached"],
        ["own note", "attached"],
      ],
    );
    assert.ok(!JSON.stringify([postText, highlights]).includes("Gone words"));

    const statuses = async () =>
      (await instance.detail(first.id)).highlights.items.map(({ status }) => status);
    const { db, files } = instance.core;
    const restored = await restoredHighlightsAnchored({ db, files }, first.id, 1_000_000);

    for (const write of restored.writes) await db.batch([write]);

    assert.deepEqual(await statuses(), ["attached", "unattached", "attached"]);
    await stored(thread([{ ...twin, parentId: id }], { id, text: own }), null);
    assert.deepEqual(await statuses(), ["attached", "unattached", "attached"]);
  });

  it("goes on with the older of two answers by the author to the same post, whatever their order", async () => {
    const id = "1000000000000000251";
    const own = "The first post of a fork.";
    const [older, newer] = ["The part that goes on.", "A later aside."];
    const { postText } = await stored(
      thread(
        [
          reply(BigInt(id) + 2n, id, { author: "someone", text: newer }),
          reply(BigInt(id) + 1n, id, { author: "someone", text: older }),
        ],
        { id, text: own },
      ),
      null,
    );

    assert.equal(postText, `${own}\n\n${older}`);
  });

  it("cuts only the Author thread follow-up that X reports gone, and says a part was not saved", async () => {
    const id = "1000000000000000151";
    const quoted = "1000000000000000094";
    const own = "The first post of an Author thread.";
    const [second, third] = ["The second part, which X withdrew.", "The third part, kept."];
    const parts = [
      reply(BigInt(id) + 1n, id, { author: "someone", text: second }),
      reply(BigInt(id) + 2n, BigInt(id) + 1n, { author: "someone", text: third }),
    ];
    const first = await stored(thread(parts, { id, text: own }), quoted);

    await marked(first, "second part");
    await marked(first, "The third part");
    assert.deepEqual(await gone(parts[0]?.id ?? ""), { kind: "applied", removed: 1, refreshed: 0 });

    const cut = await instance.detail(first.id);
    const block = `${headerOf(quoted)}\n>\n> q`;

    assert.equal(cut.postText, `${own}\n\n${block}\n\n${third}\n\n${NOT_CONFIRMED}`);
    assert.deepEqual(placed(first.id, cut.postText ?? ""), [
      [id, "post", own],
      [quoted, "quoted", block],
      [parts[1]?.id, "follow-up", third],
    ]);
    assert.deepEqual(
      cut.highlights.items.map(({ selector, status }) => [selector.exact, status]),
      [["The third part", "attached"]],
    );

    assert.deepEqual(await gone(parts[1]?.id ?? ""), { kind: "applied", removed: 1, refreshed: 0 });
    assert.equal(
      (await instance.detail(first.id)).postText,
      `${own}\n\n${block}\n\n${NOT_CONFIRMED}`,
    );
  });

  it("says a Highlight is no longer found when its comment was only in the thread that a cut drops", async () => {
    const id = "1000000000000000181";
    const url = `https://x.com/someone/status/${id}`;
    const followUp = reply(BigInt(id) + 1n, id, { author: "someone", text: "A second part." });
    const answer = reply(BigInt(id) + 2n, id);
    const { saved } = xClient(instance);
    const item = await saved({
      url,
      content: JSON.stringify(thread([followUp, answer], { id })),
      digest: { ...DIGEST, keptComments: [answer.id] },
    });

    await instance.settledItem(item.id);
    await marked(await instance.detail(item.id), "integrity_check", answer);
    await saved({
      url,
      content: JSON.stringify(thread([followUp, reply(BigInt(id) + 3n, id)], { id })),
    });
    await instance.settledItem(item.id);
    assert.deepEqual(await gone(followUp.id), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(
      (await instance.detail(item.id)).highlights.items.map(({ status }) => status),
      ["unattached"],
    );
  });

  passageRaces(() => instance, stored, marked, fetches);

  it("leaves an Item of another Source alone that holds a row with the id of the gone post", async () => {
    const itemId = 9001;
    const quoted = "1000000000000000096";

    instance.database.script(`
      insert into items (id, source, kind, normalized_url, original_url, saved_at, post_text) values
        (${String(itemId)}, 'article', 'article', 'https://a.example/x', 'https://a.example/x', 1, 'Own words.');
      insert into digests (item_id, title, summary, key_points, generation, created_at) values (${String(itemId)}, 'One', 'First.', '[]', 0, 1);
      insert into digest_x_posts (item_id, id) values (${String(itemId)}, '${quoted}');
      insert into x_posts (item_id, id, role, position, author, start, length) values (${String(itemId)}, '${quoted}', 'quoted', 0, 'carol', 0, 3);
    `);

    const before = itemRows(instance, itemId);

    for (const action of ["delete", "rehydrate"] as const) {
      assert.deepEqual(await appliedUnderLease(instance, [{ id: quoted, action }], Date.now()), {
        kind: "applied",
        removed: 0,
        refreshed: 0,
      });
    }

    assert.deepEqual(itemRows(instance, itemId), before);
  });

  it("clears the Item and fetches it again when a stored post has no place in the post text", async () => {
    const id = "1000000000000000161";
    const quoted = "1000000000000000095";
    const first = await stored(thread([], { id, text: "A post stored without places." }), quoted);
    const opened = fetches(first.id);

    instance.database.exec(
      "update x_posts set start = null, length = null where item_id = ? and role = 'quoted'",
      first.id,
    );
    assert.deepEqual(await gone(quoted), { kind: "applied", removed: 1, refreshed: 1 });

    assert.equal(instance.database.rowCount("items", "id = ? and post_text is null", first.id), 1);
    assert.equal(instance.database.rowCount("x_posts", "item_id = ?", first.id), 0);
    assert.equal(fetches(first.id), opened + 1);
  });
});
