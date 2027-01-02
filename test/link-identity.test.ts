import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import {
  ItemListResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { createAgentToken } from "./agent-token.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { storedItem } from "./reading-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { instanceBefore, leadsTo, page as webPage, save } from "./waiting-fixtures.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const VIDEO = "https://youtube.com/watch?v=dQw4w9WgXcQ";

const PLAYLIST = "https://youtube.com/playlist?list=PL1";

const TRACK = "https://open.spotify.com/track/4uLU6hMC?context=album";

const REDDIT_POST = "https://reddit.com/r/all/comments/1abc2d/";

const REDDIT_COMMENT = "https://reddit.com/r/all/comments/1abc2d/_/kx7z9/";

const X_POST = "https://x.com/i/status/1234567890123456789";

const SAME_ITEM: ReadonlyArray<readonly [string, string]> = [
  [`${PAGE}#install`, PAGE],
  [`${PAGE}&UTM_SOURCE=letter&FBCLID=1`, PAGE],
  ["https://owner:secret@www.example.com/guide?page=2", PAGE],
  ["https://www.www.EXAMPLE.com./guide?page=2", PAGE],
  ["https://example.com../guide?page=2", PAGE],
  [`${REPOSITORY}.git`, REPOSITORY],
  [`${REPOSITORY}.git.git`, REPOSITORY],
  ["https://github.com./Owner/Mirror.GIT", REPOSITORY],
  [`${REPOSITORY}?tab=readme-ov-file#install`, REPOSITORY],
  ["https://youtu.be/dQw4w9WgXcQ?si=token&t=42", VIDEO],
  [`${VIDEO}&list=PL1`, VIDEO],
  ["https://m.youtube.com/watch?t=1&?v=dQw4w9WgXcQ", VIDEO],
  [`${PLAYLIST}&si=token`, PLAYLIST],
  [`${TRACK}&si=token`, TRACK],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/", REDDIT_POST],
  ["https://old.reddit.com/user/ada/comments/1ABC2D", REDDIT_POST],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/kx7z9/", REDDIT_COMMENT],
  ["https://new.reddit.com/r/homelab/comments/1abc2d/x/KX7Z9?context=3", REDDIT_COMMENT],
  ["https://app.test/#/note/1", "https://app.test/#/note/1"],
  ["https://www.app.test/?utm_source=a#!about:~:text=one", "https://app.test/#!about"],
  ["https://app.test/docs#guide/install", "https://app.test/docs#guide/install"],
  ["https://app.test/#/", "https://app.test/"],
  ["https://app.test/#!", "https://app.test/"],
  ["https://app.test/#:~:text=a/b", "https://app.test/"],
  ["https://x.com/ada#/a", "https://x.com/ada"],
  ["https://www.reddit.com/r/homelab#/a", "https://reddit.com/r/homelab"],
  [`${VIDEO}#/a`, VIDEO],
  ["https://github.com/owner/mirror/issues/5#/a", "https://github.com/owner/mirror/issues/5"],
  ["https://twitter.com/Ada/status/1234567890123456789/photo/1", X_POST],
  ["https://mobile.twitter.com./ada/status/01234567890123456789", X_POST],
];

it("gives every way to write the address of one thing one saved address, which reads as itself", () => {
  const saved = SAME_ITEM.map(([, address]) => address);

  assert.deepEqual(
    SAME_ITEM.map(([written]) => parseLink(written).normalizedUrl),
    saved,
  );
  assert.deepEqual(
    saved.map((address) => parseLink(address).normalizedUrl),
    saved,
  );
});

const ADVISORY = "https://github.com/advisories/GHSA-w4g8-mp59-hhc3";

const ADVISORY_TEXT = "The parser reads past its buffer when a header is cut short. ".repeat(20);

const advisoryBefore = (t: TestContext) =>
  instanceBefore(
    t,
    ["github.com"],
    () =>
      new Response(`<title>Header parser</title><article><p>${ADVISORY_TEXT}</p></article>`, {
        headers: { "content-type": "text/html" },
      }),
  );

const failedAdvisory = (instance: Instance) =>
  storedItem(instance.core.db, {
    normalizedUrl: ADVISORY.toLowerCase(),
    originalUrl: ADVISORY,
    kind: "github-repo",
    source: "github",
    postText: null,
    fetch: "status",
  });

describe("a page of GitHub that is in no repository", () => {
  it("is not taken for a repository", () => {
    const pages = [
      ADVISORY,
      "https://github.com/git-guides/git-pull",
      "https://github.com/MCP/github",
      "https://github.com/newsletter/archive",
      "https://github.com/social-impact/areas",
      "https://github.com/trust-center/privacy",
    ];

    for (const url of pages) assert.equal(parseLink(url).kind, "link", url);
  });

  it("is saved with its title and its text, from the address as it was pasted", async (t) => {
    const { instance, asked } = await advisoryBefore(t);
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: ADVISORY,
    });

    await instance.settledItem(item.id);

    const { title, kind, postText, originalUrl } = await instance.detail(item.id);

    assert.deepEqual(
      [title, kind, postText?.trim(), originalUrl],
      ["Header parser", "article", ADVISORY_TEXT.trim(), ADVISORY],
    );
    assert.deepEqual(new Set(asked()), new Set([ADVISORY]));
  });

  it.for([ADVISORY, `${ADVISORY}?from=feed`])(
    "gives its text to the Item that failed as a repository before, when %s is pasted",
    async (pasted, t) => {
      const { instance } = await advisoryBefore(t);
      const id = await failedAdvisory(instance);

      assert.equal((await save(instance, pasted)).status, 200);
      await instance.settledItem(id);

      const { title, kind, postText } = await instance.detail(id);

      assert.deepEqual(
        [title, kind, postText?.trim()],
        ["Header parser", "article", ADVISORY_TEXT.trim()],
      );
      assert.equal(instance.database.rowCount("items"), 1);
    },
  );

  it("leaves a second Item of the same page as it is", async (t) => {
    const { instance } = await advisoryBefore(t);
    const id = await failedAdvisory(instance);
    const other = await storedItem(instance.core.db, {
      normalizedUrl: ADVISORY,
      originalUrl: ADVISORY,
      postText: "Its own text.",
    });
    const before = await instance.detail(other);

    assert.equal((await save(instance, ADVISORY)).status, 200);
    await instance.settledItem(id);
    assert.equal((await instance.detail(id)).postText?.trim(), ADVISORY_TEXT.trim());
    assert.deepEqual(await instance.detail(other), before);
    assert.equal(instance.database.rowCount("items"), 2);
  });
});

const HOSTS = [
  "example.com",
  "github.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "old.reddit.com",
  "redd.it",
  "youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "spotify.com",
  "open.spotify.com",
  "t.co",
  "bit.ly",
  "buff.ly",
  "tinyurl.com",
  "ow.ly",
  "lnkd.in",
  "dlvr.it",
  "is.gd",
];

const PATHS = [
  "",
  "/aB",
  "/Ab/Cd",
  "/Ab/Cd.git",
  "/settings/Ab",
  "/a?q=1",
  "/a/status/1",
  "/i/web/status/1",
  "/comments/b1",
  "/r/a/comments/b1/c/d",
  "/user/a/comments/b1",
  "/r/a/s/b1",
  "/watch?v=aB",
  "/playlist?list=aB",
];

function savedAs(written: string): string | null {
  return URL.canParse(written) ? parseLink(written).normalizedUrl : null;
}

it("saves every standard way to write a host under one address", () => {
  for (const host of HOSTS) {
    assert.notEqual(savedAs(`https://${host}/aB`), null, host);
  }

  const differing = HOSTS.flatMap((host) =>
    PATHS.flatMap((path) => {
      const plain = savedAs(`https://${host}${path}`);

      return [
        `https://${host}.${path}`,
        `https://${host.toUpperCase()}${path}`,
        `https://${host}:443${path}`,
        `https://www.${host}${path}`,
        `https://${host}${path}#Section`,
      ].filter((written) => savedAs(written) !== plain);
    }),
  );

  assert.deepEqual(differing.slice(0, 12), []);
});

it.each(["https://bit.ly/3AbCdE", "https://www.reddit.com/r/science/s/AbCdEfGhIj"])(
  "saves no Item under %s, sent alone or with a page",
  async (shortLink) => {
    const site = await outsideServer((url) =>
      url === shortLink
        ? new Response(null, { status: 301, headers: { location: REDDIT_POST } })
        : new Response("The words of a page."),
    );

    onTestFinished(() => site.stop());

    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

    const page = { title: "A page", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };
    const paged = await instance.send("POST", "/api/v1/items", { url: shortLink, page });

    assert.equal(paged.status, 400);
    assert.ok((await instance.send("POST", "/api/v1/items", { url: shortLink })).status < 300);
    assert.deepEqual(
      instance.database.rows(
        z.object({ address: z.string() }),
        "select normalized_url as address from items",
      ),
      [{ address: REDDIT_POST }],
    );
  },
);

const NOTE = "https://app.test/#/note/";

const noteText = (words: string) => `${words} that was read in a tab of the browser. `.repeat(20);

const notePage = (words: string) => ({ title: words, markdown: noteText(words) });

it("keeps the text of each page of an app that names its pages after the #", async (t) => {
  const { instance } = await instanceBefore(t, ["app.test"], webPage);
  const saved: Array<number> = [];

  for (const words of ["First", "Second"]) {
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: `${NOTE}${words}`,
      page: notePage(words),
    });

    await instance.settledItem(item.id);
    saved.push(item.id);
  }

  const details = await Promise.all(saved.map((id) => instance.detail(id)));

  assert.deepEqual(
    details.map(({ title, normalizedUrl, postText }) => [title, normalizedUrl, postText?.trim()]),
    ["First", "Second"].map((words) => [words, `${NOTE}${words}`, noteText(words).trim()]),
  );
});

it("still reads and restores a page that waits on an Item saved without its part after the #", async (t) => {
  const { instance } = await instanceBefore(t, ["app.test"], webPage);
  const { instance: target } = await instanceBefore(t, ["app.test"], webPage);

  instance.database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at) values ('other', 'link', 'https://app.test/', ?, 1)",
    `${NOTE}1`,
  );
  instance.database.exec(
    "insert into pending_pages (item_id, address, page) values (1, ?, ?)",
    `${NOTE}1`,
    JSON.stringify(notePage("Old")),
  );
  instance.database.exec(
    "insert into jobs (kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values ('fetch', 1, ?, 'queued', ?, 0, 0)",
    `${NOTE}1`,
    Date.now() + 3_600_000,
  );

  await startedRestore(target, await exportedZip(instance));
  await restoredDone(target);
  assert.equal(target.database.rowCount("pending_pages", "address = ?", `${NOTE}1`), 1);
  assert.equal((await save(target, `${NOTE}1`)).status, 200);
  await target.settledItem(1);
  assert.equal((await target.detail(1)).postText?.trim(), noteText("Old").trim());
  assert.equal(target.database.rowCount("items"), 1);

  instance.database.exec("update jobs set next_attempt_at = 1 where kind = 'fetch'");
  await instance.core.jobs.enqueue([1], 0);
  await instance.settledItem(1);

  const { normalizedUrl, title, postText } = await instance.detail(1);

  assert.deepEqual([normalizedUrl, title], ["https://app.test/", "Old"]);
  assert.equal(postText?.trim(), noteText("Old").trim());
});

const found = async (instance: Instance, url: string) =>
  (
    await instance.read(
      "GET",
      `/api/v1/items?url=${encodeURIComponent(url)}`,
      ItemListResponseSchema,
    )
  ).items.map(({ id }) => id);

describe("an Item that an earlier build stored under a key that its address has no more", () => {
  const OLD = [
    { key: "https://app.test/", original: `${NOTE}1`, other: `${NOTE}2` },
    {
      key: "https://amzn.to/abc",
      original: "https://amzn.to/abc?utm_source=a",
      other: "https://amzn.to/abc",
    },
  ];

  const holding = async (t: TestContext, { key, original }: Readonly<(typeof OLD)[number]>) => {
    const { instance } = await instanceBefore(t, ["app.test", "amzn.to", "shop.test"], (url) =>
      url.startsWith("https://amzn.to") ? leadsTo("https://shop.test/a") : webPage(),
    );

    await storedItem(instance.core.db, { normalizedUrl: key, originalUrl: original });

    return instance;
  };

  it.for(OLD)("is found by $original and by no other address", async (old, t) => {
    const instance = await holding(t, old);
    const { value: token } = await createAgentToken(instance, "one", {
      scopes: ["read", "add"],
      dailyBudget: 1,
    });

    instance.database.exec("update items set added_by_token = 1, saved_at = ?", Date.now());
    assert.deepEqual(await found(instance, old.original), [1]);
    assert.deepEqual(await found(instance, old.other), []);

    const single = await instance.sendWithToken(token, "POST", "/api/v1/items", {
      url: old.original,
    });
    const listed = await instance.sendWithToken(token, "POST", "/api/v1/items/batch", {
      links: [{ url: old.original }, { url: old.original }],
    });

    assert.deepEqual([single.status, listed.status], [200, 200], single.body);
    await instance.settledItem(1);
    assert.deepEqual(
      [instance.database.rowCount("items"), instance.database.rowCount("item_aliases")],
      [1, 0],
    );
    assert.equal((await save(instance, old.other)).status, 201);
    assert.equal(instance.database.rowCount("items"), 2);
  });

  it.for(OLD)("stays apart from $other in one list with $original", async (old, t) => {
    const instance = await holding(t, old);
    const { status } = await instance.send("POST", "/api/v1/items/batch", {
      links: [{ url: old.original }, { url: `${NOTE}2` }, { url: `${NOTE}1/` }],
    });

    assert.equal(status, 200);
    assert.deepEqual(await found(instance, old.original), [1]);
    assert.deepEqual(await found(instance, `${NOTE}2`), [2]);
  });

  it("takes the page that is sent for its own address", async (t) => {
    const instance = await holding(t, {
      key: "https://app.test/",
      original: `${NOTE}1`,
      other: `${NOTE}2`,
    });

    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: `${NOTE}1`,
      page: notePage("New"),
    });

    assert.equal(item.id, 1);
    await instance.settledItem(1);
    assert.equal((await instance.detail(1)).title, "New");
    assert.equal(instance.database.rowCount("items"), 1);
  });
});
