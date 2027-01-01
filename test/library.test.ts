import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import {
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { SaveRefusalSchema } from "../src/core/contract/save-wire.ts";
import { itemTextAt, postTextKey } from "./file-store-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { openWeb } from "./outside-server.ts";
import { DIGEST } from "./supplied-digest-fixtures.ts";

interface Supplied {
  readonly page?: Json;
  readonly content?: Json;
  readonly digest?: Json;
}

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead and check it opens cleanly before trusting it.";

const BODY = Array.from({ length: 6 }, () => SENTENCE).join("\n\n");

const ARTICLE = "https://example.com/guides/backing-up-sqlite";

const SECRET_WORD = "quokkafruit";

const DELETED_WORD = "wombatplum";

const NOTE_WORD = "marmotnote";

const NOTE_BODY = `Try this on the home server, ${NOTE_WORD}`;

const READ_AS_TYPED = "Co\u00ADoperate with q\u200Bq and Işık, ᲐᲑᲒ, สัวสดี and हाथ दिन.";

const PAGE = {
  markdown: `${BODY}\n\nThe ${SECRET_WORD} rule: verify every backup by opening it. ${READ_AS_TYPED}`,
  title: "Backing up SQLite",
  author: "Ada Example",
};

const JobIdSchema = z.object({ id: z.number() });

describe("a link the owner pastes reaches the library, and the owner finds, reads and removes it", () => {
  let instance: Instance;
  let web: Awaited<ReturnType<typeof openWeb>>;

  beforeAll(async () => {
    web = await openWeb("example.com", "nowhere.invalid");
    instance = await Instance.start({ network: web.network });
    await instance.setUp();
  });

  afterAll(async () => {
    await instance.close();
    await web.stop();
  });

  const paste = (url: string, supplied: Supplied) =>
    instance.read("POST", "/api/v1/items", SavedItemResponseSchema, { url, ...supplied });

  const storedText = async (markdown: string) => {
    const { item } = await paste(`https://example.com/guides/${crypto.randomUUID()}`, {
      page: { ...PAGE, markdown },
    });

    await instance.settledItem(item.id);

    return (await instance.detail(item.id)).postText;
  };

  const listed = async (query: string) =>
    (await instance.read("GET", `/api/v1/items${query}`, ItemReadResponseSchema)).items.map(
      ({ id }) => id,
    );

  it("publishes a supplied page with a caller-sent Digest, and the list, search and Reader show it", async () => {
    const { item: saved } = await paste(ARTICLE, { page: PAGE, digest: DIGEST });

    assert.equal(saved.status, "processing");

    const settled = await instance.settledItem(saved.id);
    const page = await instance.read("GET", "/api/v1/items", ItemReadResponseSchema);
    const { title: shownTitle, topic: digestTopic, tags } = DIGEST;
    const digest = { shownTitle, digestTitle: shownTitle, digestTopic, tags };
    assert.partialDeepStrictEqual(settled, { ...digest, status: "ready" });
    assert.equal(settled.digestTopicKey, "databases");
    assert.deepEqual(page.items, [settled]);
    assert.deepEqual(await listed(`?q=${SECRET_WORD}`), [saved.id]);
    assert.deepEqual(await listed("?q=a%20quok"), [saved.id]);
    assert.deepEqual(await listed("?q=q"), []);
    assert.deepEqual(await listed("?q=unmentioned"), []);
    assert.deepEqual(await listed("?q=safely"), [saved.id]);
    assert.deepEqual(await listed("?q=tear"), [saved.id]);
    assert.deepEqual(await listed("?q=backups"), [saved.id]);
    assert.deepEqual(await listed(`?q=${encodeURIComponent("हिंदी")}`), []);

    const typedAsRead = [
      "cooperate",
      "qq",
      "isik",
      "ışık",
      "IŞIK",
      "İŞİK",
      "ᲐᲑᲒ",
      "აბგ",
      "สัว",
      "हा",
    ];
    const found = await Promise.all(
      typedAsRead.map((typed) => listed(`?q=${encodeURIComponent(typed)}`)),
    );

    assert.deepEqual(
      found,
      typedAsRead.map(() => [saved.id]),
    );

    const reader = await instance.detail(saved.id);

    assert.equal(reader.postText?.includes(SECRET_WORD), true);
    assert.equal(reader.author, PAGE.author);
    assert.deepEqual(reader.digest?.keyPoints, DIGEST.keyPoints);
  });

  it("stores a Digest that a caller wrote by the old rules without its Summary, cut to the lines the Reader shows, and keeps its Tags when it goes", async () => {
    const points = Array.from({ length: 11 }, (_, at) => `Point ${String(at)}`);
    const { item } = await paste("https://example.com/guides/old-rules", {
      page: PAGE,
      digest: { ...DIGEST, summary: "A line.\nAnother.", keyPoints: ["x".repeat(201), ...points] },
    });

    await instance.settledItem(item.id);
    assert.deepEqual((await instance.detail(item.id)).digest, {
      keyPoints: points.slice(0, 5),
      fromComments: [],
    });

    instance.database.exec("delete from digests where item_id = ?", item.id);

    const { digest, tags } = await instance.detail(item.id);

    assert.deepEqual([digest, tags], [null, DIGEST.tags]);
  });

  it("answers with a new Item that is processing and hands its job to the queue at once, for a link alone and for a supplied page", async () => {
    const enqueued = vi.spyOn(instance.core.jobs, "enqueue");

    const jobsAfter = async (url: string, supplied: Supplied) => {
      enqueued.mockClear();

      const { item } = await paste(url, supplied);

      assert.equal(item.status, "processing");

      const [first] = enqueued.mock.calls;
      const opened = instance.database.rows(
        JobIdSchema,
        "select id from jobs where item_id = ? order by id limit 1",
        item.id,
      );

      assert.equal(opened.length, 1);
      assert.deepEqual(first, [opened.map(({ id }) => id), 0]);

      return instance.settledItem(item.id);
    };

    await jobsAfter("https://nowhere.invalid/guide", {});
    await jobsAfter("https://example.com/guides/queued-at-once", { page: PAGE });
  });

  it("refuses a Digest whose Topic or Tag shows nothing", async () => {
    const link = { url: "https://example.com/guides/unnamed", page: PAGE };

    for (const nameless of [{ topic: "\u200B" }, { tags: ["\u200B"] }]) {
      const refused = await instance.send("POST", "/api/v1/items", {
        ...link,
        digest: { ...DIGEST, ...nameless },
      });

      assert.equal(refused.status, 400, refused.body);
    }
  });

  it("stores the text of a page only when it has the words of an article", async () => {
    const enough = Array.from({ length: 100 }, () => "word").join(" ");

    assert.equal(await storedText(enough.slice("word ".length)), null);
    assert.equal(await storedText(enough), enough);
  });

  it("keeps one Link-only Item when an X link is pasted again as x.com, twitter.com, with a trailing slash or with tracking", async () => {
    const first = await paste("https://x.com/someone/status/1234567890", {});
    const again = await paste("https://twitter.com/someone/status/1234567890/", {});
    const mobile = await paste("https://mobile.x.com/other/status/1234567890?s=20", {});

    assert.equal(again.item.id, first.item.id);
    assert.equal(mobile.item.id, first.item.id);
    assert.equal(first.item.kind, "x-post");
    assert.equal((await instance.settledItem(first.item.id)).fetch, "not-requested");
    assert.deepEqual(await listed("?source=x"), [first.item.id]);

    const elsewhere = "https://example.com/search?s=sqlite&si=2&t=90";

    assert.equal(parseLink(elsewhere).normalizedUrl, elsewhere);
  });

  it("refreshes the same Item with the new page when an article link is pasted again with tracking added", async () => {
    const { item: first } = await paste(ARTICLE, { page: PAGE });

    await instance.settledItem(first.id);

    const refreshed = await paste(`${ARTICLE}?utm_source=newsletter`, {
      page: { ...PAGE, markdown: `${BODY}\n\nA corrected ending about ${SECRET_WORD}.` },
    });

    await instance.settledItem(refreshed.item.id);

    assert.equal(refreshed.item.id, first.id);
    assert.equal((await instance.detail(first.id)).postText?.includes("A corrected ending"), true);
    assert.equal((await listed("?source=article")).filter((id) => id === first.id).length, 1);
  });

  it("refuses a link to a host on the Instance's own network and accepts one on a public address", async () => {
    const refusedHosts = [
      "localhost",
      "app.localhost",
      "127.0.0.1",
      "10.0.0.5",
      "192.168.1.20",
      "169.254.169.254",
      "172.20.0.5",
      "100.100.100.100",
      "localhost.",
      "[::1]",
      "[64:ff9b::10.0.0.5]",
      "[2002:a00:5::1]",
      "2130706433",
    ];

    const answers = await Promise.all(
      refusedHosts.map((host) =>
        instance.send("POST", "/api/v1/items", { url: `http://${host}:8080/admin` }),
      ),
    );

    assert.deepEqual(
      answers.map(({ status, body }) => [status, SaveRefusalSchema.parse(JSON.parse(body)).code]),
      refusedHosts.map(() => [400, "refused-host"]),
    );

    const publicHosts = ["8.8.8.8", "[2606:4700:4700::1111]"];

    const settled = await Promise.all(
      publicHosts.map(async (host) => {
        const { item } = await paste(`https://${host}/guide`, { page: PAGE });

        return (await instance.settledItem(item.id)).status;
      }),
    );

    assert.deepEqual(
      settled,
      publicHosts.map(() => "ready"),
    );
  });

  it("saves a Highlight and a Note, reads them back, and removes the Item from the list and search when it is deleted, leaving its files to the file sweep", async () => {
    const { item: saved } = await paste("https://example.com/guides/highlight-me", {
      page: {
        ...PAGE,
        markdown: `${PAGE.markdown}\n\nThe ${DELETED_WORD} note stays with this Item.`,
      },
      digest: DIGEST,
    });

    await instance.settledItem(saved.id);

    const reader = await instance.detail(saved.id);
    const text = reader.postText ?? "";
    const quote = "online backup command";

    const { highlight } = await instance.read(
      "POST",
      `/api/items/${String(saved.id)}/highlights`,
      HighlightResponseSchema,
      {
        target: { kind: "post" },
        revision: reader.highlights.revisions.post,
        selector: selectorIn(text, quote),
      },
    );

    assert.equal(highlight.status, "attached");

    const { note } = await instance.read(
      "PUT",
      `/api/items/${String(saved.id)}/note`,
      NoteResponseSchema,
      { body: NOTE_BODY, revision: reader.note.revision },
    );

    assert.equal(note.body, NOTE_BODY);

    const kept = await instance.detail(saved.id);

    assert.deepEqual(
      kept.highlights.items.map(({ id, status }) => [id, status]),
      [[highlight.id, "attached"]],
    );
    assert.equal(kept.note.body, note.body);
    assert.deepEqual(await listed(`?q=${NOTE_WORD}`), [saved.id]);
    assert.deepEqual(await listed(`?q=${DELETED_WORD}`), [saved.id]);

    const key = postTextKey(saved.id);
    const itemFiles = async () =>
      (await instance.core.files.list(`items/${String(saved.id)}/`, null, 10)).keys;

    await instance.core.files.put(key, new TextEncoder().encode(text));
    itemTextAt(instance, saved.id, key);

    assert.equal((await instance.send("DELETE", `/api/v1/items/${String(saved.id)}`)).status, 204);
    assert.equal((await instance.send("GET", `/api/v1/items/${String(saved.id)}`)).status, 404);
    assert.equal((await listed("")).includes(saved.id), false);
    assert.deepEqual(await listed(`?q=${NOTE_WORD}`), []);
    assert.deepEqual(await listed(`?q=${DELETED_WORD}`), []);
    assert.deepEqual(await itemFiles(), [key]);

    instance.database.exec("delete from scheduled_runs where task = 'sweep'");
    await instance.tick();
    assert.deepEqual(await itemFiles(), []);
  });
});
