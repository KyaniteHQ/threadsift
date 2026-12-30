import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { fillSearch } from "../src/features/item/core/search-fill.ts";
import { keepNote } from "./highlights-page-fixtures.ts";
import { Instance } from "./instance.ts";
import { inOrder, jobLoopIdle } from "./library-fixtures.ts";
import { FACT, readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { afterEachBatch } from "./restore-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";
import { marked } from "./x-withdraw-item.ts";

const POST = "1000000000000001000";

const FILLER = 60;

type Columns = NonNullable<Parameters<typeof storedItem>[1]>;

const LINK = { source: "other", kind: "link", postText: null } as const satisfies Columns;

const at = (address: string) => ({ normalizedUrl: address, originalUrl: address });

const reddit = "https://www.reddit.com/r/keebworkshop/comments/abc123/";

const LIBRARY = {
  opened: { ...LINK, title: "Restore drill for a small server", opened: true },
  author: { title: "Plain words", author: "Mirela Popescu" },
  topic: { ...LINK, title: "Thin spaces", topicId: 1 },
  note: { ...LINK, title: "Left alone" },
  community: { ...LINK, source: "reddit", kind: "reddit-post", title: "Quiet", ...at(reddit) },
  site: { ...LINK, title: "Handbook", ...at("https://www.quarry.example/handbook") },
  pods: { ...LINK, title: "Why Kubernetes pods stop with code 137" },
  japanese: { ...LINK, title: "東京の地下鉄を一日で回る" },
  thai: { title: "Lunch", postText: "ถ้าอยากกินส้มตำ ให้ไปตลาดเช้า" },
  buried: { title: "Paths", postText: `${"Stone. ".repeat(90)}Gravel **paths** drain.` },
} as const satisfies Readonly<Record<string, Columns>>;

async function inFound(instance: Instance, queries: ReadonlyArray<string>) {
  const counts: Array<number> = [];

  await inOrder(queries, async (q) => {
    const { search } = await instance.read("GET", `/api/items?q=${q}`, ItemListResponseSchema);

    counts.push(search?.close === true ? 0 : (search?.places.length ?? 0));
  });

  return counts;
}

describe("a search reads the whole library and says why each Item is found", () => {
  let instance: Instance;
  const ids = new Map<string, number>();

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      "insert into topics (id, key, name) values (1, 'typography', 'Typography')",
    );

    const { db } = instance.core;

    await inOrder(Object.entries(LIBRARY), async ([name, columns]) => {
      ids.set(name, await storedItem(db, columns));
    });

    await inOrder(Array.from({ length: FILLER }), async () => {
      await storedItem(db, { ...LINK, title: "Gravel" });
    });
    await fillSearch(instance.core);
    ids.set("thread", await readerOf(() => instance).paste(POST, { content: threadOf(POST) }));
    await instance.settledItem(ids.get("thread") ?? 0);
    await keepNote(instance, Date.now(), {
      itemId: ids.get("note") ?? 0,
      body: "Borrowed from **Selin**, give it back.",
      revision: 0,
    });
  });

  afterAll(() => instance.close());

  const searched = (query: string) =>
    instance.read("GET", `/api/items?${query}`, ItemListResponseSchema);

  type Case = readonly [query: string, name: string, kind: string, text: string];

  const finds =
    (close: boolean) =>
    async ([query, name, kind, text]: Case) => {
      const { items, search, next } = await searched(query);
      const id = ids.get(name);

      assert.equal(items[0]?.id, id);
      assert.equal(next, null);
      assert.partialDeepStrictEqual(search, { close, places: [{ id, kind, text }] });
      assert.equal(search?.places.length, items.length);
    };

  const PATHS = "…Stone. Stone. Stone. Stone. Stone. Gravel paths drain.";

  it.for<Case>([
    ["q=restore drill", "opened", "title", "Restore drill for a small server"],
    ["q=mirela", "author", "author", "Mirela Popescu"],
    ["q=typography", "topic", "topic", "Typography"],
    ["q=selin", "note", "note", "Borrowed from Selin, give it back."],
    ["q=keebworkshop", "community", "community", "r/keebworkshop"],
    ["q=quarry", "site", "site", "quarry.example"],
    ["q=busy copy sixth", "thread", "comment", `${FACT} Sixth.`],
    ["q=gravel&source=article", "buried", "post-text", PATHS],
    ["q=地下鉄", "japanese", "title", "東京の地下鉄を一日で回る"],
    ["q=ส้มตำ", "thai", "post-text", "ถ้าอยากกินส้มตำ ให้ไปตลาดเช้า"],
  ])("%s finds what holds every word", finds(false));

  it.for<Case>([
    ["q=kubernets", "pods", "title", "Why Kubernetes pods stop with code 137"],
    ["q=restore giraffe drill", "opened", "title", "Restore drill for a small server"],
    ["q=paths gravle drian&source=article", "buried", "post-text", PATHS],
  ])("%s finds what is close", finds(true));

  it("shows the 50 best matches, a title before a text, and counts them all", async () => {
    const { items, counts, next } = await searched("q=gravel");
    const countOf = (source: string) => counts.sources.find(({ key }) => key === source)?.count;

    assert.equal(items.length, 50);
    assert.ok(items.every(({ title }) => title === "Gravel"));
    assert.equal(next, null);
    assert.deepEqual([countOf("other"), countOf("article")], [FILLER, 1]);
  });

  it("finds nothing for a word that resembles no other, and refuses a cursor", async () => {
    const { items, search } = await searched("q=zebra");
    const refused = await instance.send("GET", "/api/items?q=gravel&cursor=1.1");

    assert.deepEqual([items, search], [[], { close: false, words: ["zebra"], places: [] }]);
    assert.equal(refused.status, 400);
  });
});

it("finds only the comments that the Reader shows", async (t) => {
  const { instance } = await container(t);
  const { paste } = readerOf(() => instance);
  const content = threadOf(POST);
  const id = await paste(POST, { content });
  const found = () =>
    inFound(
      instance,
      ["first", "third", "sixth"].map((word) => `busy ${word}`),
    );

  await instance.settledItem(id);
  assert.deepEqual(await found(), [1, 1, 1]);
  await marked(instance, id, `${FACT} Third.`, "Third", replyOf(POST, 3));
  await paste(POST, { content, digest: { ...DIGEST, keptComments: [replyOf(POST, 6)] } });
  await instance.settledItem(id);
  assert.deepEqual(await found(), [0, 1, 1], "a Digest shows its Kept and the marked comments");

  const [highlight] = (await instance.detail(id)).highlights.items;

  await instance.send("DELETE", `/api/items/${String(id)}/highlights/${String(highlight?.id)}`);
  assert.deepEqual(await found(), [0, 0, 1]);
});

it("indexes the Items of an older build without overwriting a Note saved meanwhile", async (t) => {
  let meanwhile: (() => ReturnType<typeof keepNote>) | undefined;
  const instance = await Instance.start({
    wrapDatabase: (db) =>
      afterEachBatch(db, async () => {
        const change = meanwhile;

        meanwhile = undefined;
        await change?.();
      }),
  });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const { db } = instance.core;
  const link = parseLink("https://x.com/asker/status/1000000000000002000").normalizedUrl;
  const id = await storedItem(db, { title: "Old", author: "Mirela", ...at(link) });
  const parts = () =>
    instance.database.count(
      "select count(*) as n from search_parts where kind in ('author', 'site', 'title') or folded = 'fresh words'",
    );

  await keepNote(instance, Date.now(), { itemId: id, body: "First words", revision: 0 });
  await instance.read("POST", "/api/items", ItemListResponseSchema.pick({}), { url: link });
  await jobLoopIdle(instance);
  assert.equal(parts(), 0, "a link saved again does not count as indexed");
  meanwhile = () =>
    keepNote(instance, Date.now(), { itemId: id, body: "Fresh words", revision: 1 });
  await fillSearch(instance.core);
  assert.equal(parts(), 1);
  await fillSearch(instance.core);
  assert.equal(parts(), 4);
});
