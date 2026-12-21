import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { codePointCount } from "../src/core/contract/code-points.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { passageRaces, withdrawnQuote } from "./x-passage-race.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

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

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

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

  it("places the quoted post in a post text that holds a line separator and a paragraph separator", async () => {
    const id = "1000000000000000121";
    const quoted = "1000000000000000091";
    const text = "A root with a\u2028line separator and a\u2029paragraph separator";
    const detail = await stored(thread([], { id, text }), quoted);
    const saved = detail.postText ?? "";

    assert.deepEqual(detail.quoteChain, [
      {
        id: quoted,
        author: "carol",
        postedAt: Date.parse(POSTED),
        start: codePointCount(saved, saved.indexOf(headerOf(quoted))),
      },
    ]);
  });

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

  it("deletes the stored photo of a quoted post that X reports gone", async () => {
    const id = "1000000000000000141";
    const quoted = "1000000000000000093";
    const value = thread([], { id, text: "A post that quotes a photo." });
    const { id: itemId } = await stored(value, null);
    const key = `items/${String(itemId)}/img-1-1-0.png`;

    await stored(value, quoted, `![a photo](/api/files/${key})`);
    await instance.core.files.put(key, new TextEncoder().encode("photo"));
    instance.database.exec(
      "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', 'https://pbs.twimg.com/media/quoted.png', 0, 'stored', ?, 'image/png', 5)",
      itemId,
      key,
    );
    assert.deepEqual(await gone(quoted), { kind: "applied", removed: 1, refreshed: 0 });

    assert.equal(instance.database.rowCount("media", "item_id = ?", itemId), 0);
    assert.deepEqual(
      (await instance.core.files.list(`items/${String(itemId)}/`, null, 10)).keys,
      [],
    );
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
  });

  it("removes the Highlights that reach into the follow-up that X reports gone, and keeps the one in the next follow-up in its place, when both open with the same words", async () => {
    const id = "1000000000000000171";
    const opening = "Both parts open with these words";
    const parts = ["and X withdrew this part.", "and this part is kept."].map((rest, at) =>
      reply(BigInt(id) + BigInt(at + 1), BigInt(id) + BigInt(at), {
        author: "someone",
        text: `${opening}, ${rest}`,
      }),
    );
    const first = await stored(thread(parts, { id, text: "The first post of a thread." }), null);

    await marked(first, opening);
    await marked(first, "a thread.\nBoth parts");
    await marked(first, opening, null, projectText(first.postText ?? "").lastIndexOf(opening));
    const staying = (await instance.detail(first.id)).highlights.items.at(-1);
    assert.deepEqual(await gone(parts[0]?.id ?? ""), { kind: "applied", removed: 1, refreshed: 0 });

    const cut = await instance.detail(first.id);
    const shown = projectText(cut.postText ?? "");

    assert.deepEqual(
      cut.highlights.items.map((held) => [held.id, held.status === "attached" && held.start]),
      [[staying?.id, codePointCount(shown, shown.indexOf(opening))]],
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
