import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import {
  ItemListResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { pageOf, spellingsOf } from "../src/core/contract/link-spellings.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { createAgentToken } from "./agent-token.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import type { Answer, Instance, Json } from "./instance.ts";
import { keepPassage } from "./passage-fixtures.ts";
import { storedItem } from "./reading-fixtures.ts";
import { aliasesAt, pasteVia } from "./short-link-fixtures.ts";
import { DIGEST } from "./supplied-digest-fixtures.ts";
import {
  answers,
  instanceBefore,
  leadsTo,
  page as webPage,
  save,
  sweepAt,
  waitingLinks,
} from "./waiting-fixtures.ts";

const SHORT = "https://amzn.to/abc";

const HOSTS = [
  "site.test",
  "amzn.to",
  "en.wikipedia.org",
  "en.m.wikipedia.org",
  "x.com",
  "twitter.com",
  "reddit.com",
  "www.reddit.com",
  "old.reddit.com",
  "github.com",
  "youtube.com",
  "www.youtube.com",
];

const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["https://site.test/a", "http://site.test/a"],
  ["https://site.test/b", "https://site.test/b/"],
  ["https://site.test/c?x=1&y=2", "https://site.test/c?y=2&x=1"],
  ["https://site.test/~ada", "https://site.test/%7Eada"],
  ["https://site.test/caf%C3%A9", "https://site.test/caf%c3%a9"],
  ["https://en.wikipedia.org/wiki/SQLite", "https://en.m.wikipedia.org/wiki/SQLite"],
  ["https://x.com/ada", "https://twitter.com/ada"],
  ["https://www.reddit.com/r/selfhosted", "https://old.reddit.com/r/selfhosted/"],
  ["https://github.com/Owner/Mirror/issues/5", "https://github.com/owner/mirror/issues/5"],
  ["https://github.com/Owner/mirror/pull/6", "https://github.com/owner/Mirror/pull/6/"],
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"],
  ["http://site.test/d/?b=%7e&a=2", "https://site.test/d?a=2&b=~"],
];

const BOTH_WAYS = PAIRS.flatMap(([one, other]) => [[one, other] as const, [other, one] as const]);

const DIFFERENT: ReadonlyArray<readonly [string, string]> = [
  ["https://site.test/", "https://site.test/a"],
  ["https://site.test/a", "https://site.test/A"],
  ["https://site.test/a.html", "https://site.test/a.html/"],
  ["https://site.test/a//", "https://site.test/a/"],
  ["https://site.test:8443/a", "http://site.test:8443/a"],
  ["https://site.test/c?x=1&x=2&y=3", "https://site.test/c?x=2&x=1&y=3"],
  ["https://site.test/c?x=1&y=2", "https://site.test/c?x=2&y=1"],
  ["https://site.test/a%2Fb", "https://site.test/a/b"],
  ["https://site.test/#/note/1", "https://site.test/#/note/2"],
  ["https://site.test/#/note/1", "https://site.test/"],
  [
    "https://github.com/owner/mirror/blob/main/README",
    "https://github.com/owner/mirror/blob/main/readme",
  ],
  ["https://github.com/owner/mirror", "https://github.com/owner/mirror/tree/main"],
  ["https://en.wikipedia.org/wiki/SQLite", "https://de.wikipedia.org/wiki/SQLite"],
  ["https://youtube.com/shorts/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcq"],
];

const WORDS = "A page that somebody read keeps its own words when another address names it. ";

const page = {
  title: "The other page",
  markdown: "Other words that must not land.\n\n".repeat(60),
};

const TABLES = [
  "items",
  "digests",
  "supplied_digests",
  "highlights",
  "notes",
  "pending_pages",
  "jobs",
  "item_revisions",
  "waiting_links",
];

const stored = (instance: Instance) =>
  TABLES.map((table) => [
    table,
    instance.database.rows(z.record(z.string(), z.unknown()), `select * from ${table}`),
  ]);

const savedOf = ({ status, body }: Answer) => {
  assert.equal(status, 200, body);

  const { item, unchanged } = SavedItemResponseSchema.parse(JSON.parse(body));

  return { id: item.id, unchanged };
};

async function ways(instance: Instance) {
  const token = await createAgentToken(instance, "extension", { scopes: ["read", "add"] });
  const byToken = (body: Json) =>
    instance.sendWithToken(token.value, "POST", "/api/v1/items", body);
  const byOwner = (body: Json) => instance.send("POST", "/api/v1/items", body);

  return {
    "a link with a Read and Add token": (url: string) => byToken({ url }),
    "a page with a Read and Add token": (url: string) => byToken({ url, page }),
    "a link by the owner": (url: string) => byOwner({ url }),
    "a link with a Digest": (url: string) => byOwner({ url, digest: DIGEST }),
    "a page with Delete": (url: string) => byOwner({ url, page, digest: DIGEST }),
  };
}

const pageAt = (url: string) => pageOf(parseLink(url).normalizedUrl);

const takesPage = (url: string) => new URL(url).hostname.endsWith("site.test");

const holding = (t: TestContext) => instanceBefore(t, HOSTS, webPage);

describe("two ways to write one address", () => {
  it("name one page, and only those two do", () => {
    for (const [one, other] of PAIRS) assert.equal(pageAt(one), pageAt(other), other);
    for (const [one, other] of DIFFERENT) assert.notEqual(pageAt(one), pageAt(other), other);
  });

  it("are all of the page that they are looked up for, and never too many for one statement", () => {
    const long = `https://site.test/${"a".repeat(20_000)}?a=1&b=2`;

    for (const url of [...PAIRS, ...DIFFERENT].flat()) {
      const { normalizedUrl } = parseLink(url);
      const pages = spellingsOf(normalizedUrl).map((spelling) => pageOf(spelling));

      assert.deepEqual(new Set(pages), new Set([pageOf(normalizedUrl)]), url);
    }

    assert.deepEqual(spellingsOf(long), []);
    assert.ok(spellingsOf("https://site.test/~a?a=1&b=2&c=3&d=4").join("").length < 60_000);
  });

  it.for(BOTH_WAYS)("find the Item %s from %s and leave it as it is", async ([held, other], t) => {
    const { instance, asked } = await holding(t);
    const { normalizedUrl, kind, source } = parseLink(held);
    const id = await storedItem(instance.core.db, {
      normalizedUrl,
      originalUrl: held,
      kind,
      source,
      postText: WORDS,
    });
    const saves = await ways(instance);
    const before = stored(instance);

    for (const [name, saved] of Object.entries(saves)) {
      if (name.includes("page") && !takesPage(other)) continue;

      assert.deepEqual(savedOf(await saved(other)), { id, unchanged: true }, name);
      assert.deepEqual(stored(instance), before, name);
    }

    const batch = await instance.send("POST", "/api/v1/items/batch", {
      links: [{ url: other, digest: DIGEST }, { url: held }],
    });
    const found = await instance.read(
      "GET",
      `/api/v1/items?${new URLSearchParams({ url: other }).toString()}`,
      ItemListResponseSchema,
    );

    assert.deepEqual(outcomesOf(batch), ["known", "known"]);
    assert.deepEqual(stored(instance), before);
    assert.deepEqual(asked(), []);
    assert.deepEqual(
      found.items.map((item) => item.id),
      [id],
    );
  });

  it.for(BOTH_WAYS)("sent in one list, %s and %s become one Item", async ([first, second], t) => {
    const { instance } = await holding(t);
    const token = await createAgentToken(instance, "one a day", { dailyBudget: 1 });
    const links = [{ url: first }, { url: second }, { url: first }];
    const batch = await instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
      links,
    });

    assert.equal(batch.status, 200, batch.body);
    assert.deepEqual(outcomesOf(batch), ["added", "known", "known"]);
    assert.deepEqual(
      storedItems(instance).map(({ url }) => url),
      [parseLink(first).normalizedUrl],
    );
  });

  it("keep the text, the Digest, the Highlight and the address that were read first", async (t) => {
    const { instance, asked } = await holding(t);
    const first = {
      url: "https://site.test/read",
      page: { title: "Read first", markdown: `${WORDS.repeat(12)}\n\n${WORDS.repeat(3)}` },
      digest: DIGEST,
    };
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, first);

    await instance.settledItem(item.id);
    await keepPassage(instance, item.id, "keeps its own words");

    const before = await instance.detail(item.id);
    const rows = stored(instance);

    assert.equal(before.digestTitle, DIGEST.title);
    assert.equal(before.highlights.items.length, 1);

    for (const saved of Object.values(await ways(instance))) {
      savedOf(await saved("http://site.test/read/"));
      await instance.settledItem(item.id);
    }

    assert.deepEqual(await instance.detail(item.id), before);
    assert.deepEqual(stored(instance), rows);
    assert.deepEqual(asked(), []);
  });

  it("held as two Items since before keep one each, and each is refreshed by its own", async (t) => {
    const { instance } = await holding(t);
    const { db } = instance.core;
    const [secure, plain] = ["https://site.test/two", "http://site.test/two"];
    const first = await storedItem(db, { normalizedUrl: secure, originalUrl: secure });
    const second = await storedItem(db, { normalizedUrl: plain, originalUrl: plain });

    assert.deepEqual(savedOf(await save(instance, plain)), { id: second, unchanged: undefined });
    assert.deepEqual(savedOf(await save(instance, secure)), { id: first, unchanged: undefined });
    assert.deepEqual(savedOf(await save(instance, `${plain}/`)), { id: first, unchanged: true });
  });
});

it("a page fills an Item without content that stands under another spelling, once", async (t) => {
  const { instance } = await instanceBefore(t, HOSTS, webPage);
  const held = "https://site.test/empty";
  const id = await storedItem(instance.core.db, {
    normalizedUrl: held,
    originalUrl: held,
    source: "other",
    kind: "link",
    postText: null,
  });
  const token = await createAgentToken(instance, "extension", { scopes: ["read", "add"] });
  const sent = await instance.sendWithToken(token.value, "POST", "/api/v1/items", {
    url: `${held}/`,
    page: { title: "Seen", markdown: WORDS.repeat(12) },
  });

  assert.deepEqual(savedOf(sent), { id, unchanged: undefined });
  await instance.settledItem(id);

  const filled = await instance.detail(id);

  assert.equal(filled.postText?.trim(), WORDS.repeat(12).trim());
  assert.deepEqual(
    instance.database.rows(z.object({ address: z.string() }), "select address from jobs"),
    [{ address: held }],
  );
  savedOf(await instance.send("POST", "/api/v1/items", { url: `${held}/`, page }));
  await instance.settledItem(id);
  assert.deepEqual(await instance.detail(id), filled);
});

it("a short link that ends on another spelling never moves its page into the Item", async (t) => {
  const { instance, asked } = await instanceBefore(t, HOSTS, (url) =>
    url === SHORT ? leadsTo("http://site.test/read/") : webPage(),
  );
  const held = "https://site.test/read";
  const id = await storedItem(instance.core.db, { normalizedUrl: held, originalUrl: held });
  const first = await pasteVia(instance, SHORT);

  assert.deepEqual([first.status, first.saved.item.id, first.saved.unchanged], [200, id, true]);
  assert.partialDeepStrictEqual(aliasesAt(instance, SHORT), [{ address: held, item_id: id }]);
  assert.equal(instance.database.rowCount("jobs"), 0);
  assert.equal((await instance.detail(id)).postText, "Text.");

  const opened = asked().length;

  await pasteVia(instance, SHORT);
  await instance.settledItem(id);
  assert.deepEqual(asked().slice(opened), [held]);
});

it.for([
  { name: "opens", site: webPage },
  { name: "is still closed", site: () => answers(502) },
])("a Waiting link of a page saved meanwhile goes when it $name", async ({ site }, t) => {
  let isBack = false;
  const { instance } = await instanceBefore(t, HOSTS, () => (isBack ? site() : answers(502)));
  const held = "https://site.test/late";

  assert.equal((await save(instance, "http://site.test/late")).status, 202);

  const id = await storedItem(instance.core.db, { normalizedUrl: held, originalUrl: held });
  const items = stored(instance)[0];

  isBack = true;
  await sweepAt(instance, Date.now() + 6 * 60_000);
  assert.deepEqual(await waitingLinks(instance), []);
  assert.deepEqual(stored(instance)[0], items);
  assert.equal(storedItems(instance)[0]?.id, id);
  assert.equal(instance.database.rowCount("jobs"), 0);
});

const RACED = "http://site.test/race";

it.for([
  { name: "alone", sent: (instance: Instance) => save(instance, RACED), others: 0 },
  {
    name: "in a list",
    sent: (instance: Instance) =>
      instance.send("POST", "/api/v1/items/batch", {
        links: [{ url: "https://site.test/one" }, { url: RACED }, { url: `${RACED}/` }],
      }),
    others: 1,
  },
])(
  "a page saved under one spelling while another one opens $name stays the only Item",
  async ({ sent, others }, t) => {
    let meanwhile: (() => Promise<Answer>) | null = null;
    const { instance } = await instanceBefore(t, HOSTS, async () => {
      const act = meanwhile;

      meanwhile = null;
      await act?.();

      return webPage();
    });
    const first = "https://site.test/race";

    meanwhile = () => instance.send("POST", "/api/v1/items", { url: first, page });
    assert.equal((await sent(instance)).status, 200);

    const [held, ...rest] = storedItems(instance).toSorted(({ id }, { id: other }) => id - other);

    assert.deepEqual([held?.url, rest.length], [first, others]);
    await instance.settledItem(held?.id ?? 0);
    assert.equal((await instance.detail(held?.id ?? 0)).title, page.title);
  },
);

it("four saves of one page at once, each under its own spelling, make one Item", async (t) => {
  const { instance } = await holding(t);
  const url = "https://site.test/at-once";
  const sent = await Promise.all([
    save(instance, url),
    save(instance, `${url}/`),
    instance.send("POST", "/api/v1/items", { url: url.replace("https", "http"), page }),
    instance.send("POST", "/api/v1/items", { url: `${url.replace("https", "http")}/`, page }),
  ]);

  assert.deepEqual(
    sent.map(({ status }) => status).toSorted((one, other) => one - other),
    [200, 200, 200, 201],
  );
  assert.equal(storedItems(instance).length, 1);
});

it.for([
  { name: "a page for an Item without content", body: { page }, text: null },
  { name: "a page for an Item with a text", body: { page }, text: "Text." },
  { name: "a list", body: null, text: "Text." },
])("$name removes the Waiting link of the address that is sent", async ({ body, text }, t) => {
  const { instance } = await instanceBefore(t, HOSTS, () => answers(502));
  const held = "https://site.test/waits";
  const sent = `${held}/`;

  assert.equal((await save(instance, sent)).status, 202);
  await storedItem(instance.core.db, {
    normalizedUrl: held,
    originalUrl: held,
    postText: text,
    ...(text === null ? { source: "other", kind: "link" } : null),
  });

  const answer =
    body === null
      ? await instance.send("POST", "/api/v1/items/batch", { links: [{ url: sent }] })
      : await instance.send("POST", "/api/v1/items", { url: sent, ...body });

  assert.equal(answer.status, 200, answer.body);
  assert.deepEqual(await waitingLinks(instance), []);
  assert.equal(storedItems(instance).length, 1);
});
