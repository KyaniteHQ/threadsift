import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";

import {
  ItemResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { pageLook } from "../src/core/contract/page-look.ts";
import { hasNotice, itemNotice, offersNewText } from "../web/src/paste/paste-card.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";

const PASSAGE = "the passage that was kept";

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html><head><title>${title}</title></head><body><article>${body}</article></body></html>`,
    { status, headers: { "content-type": "text/html" } },
  );

const paragraphs = (text: string, count: number) => `<p>${text}</p>`.repeat(count);

const ARTICLE = "Copying the database file while the writer is busy can tear a page of it.";

const ANSWERS = {
  good: () => page("How to back up", `<p>${textHolding(PASSAGE)}</p>${paragraphs(ARTICLE, 40)}`),
  edited: () => page("How to back up, again", paragraphs(ARTICLE, 45)),
  short: () => page("How to back up, shortened", paragraphs(ARTICLE, 12)),
  wall: () =>
    page("Just a moment...", paragraphs("Please confirm that you are a human to go on.", 20)),
  tinyWall: () => page("Just a moment...", "<p>Please wait.</p>"),
  teaser: () =>
    page(
      "Paid story",
      `${paragraphs("The first paragraph of the paid story says a little about it.", 12)}<p>Subscribe to continue reading.</p>`,
    ),
  script: () => page("An app", ""),
  large: () => page("How to back up", paragraphs("One sentence about this long page.", 160_000)),
  forbidden: () => page("Forbidden", "no", 403),
  pictures: () =>
    page(
      "Pictures",
      `${paragraphs(ARTICLE, 40)}<img src="https://example.com/lost.png" alt="A map">`,
    ),
} satisfies Readonly<Record<string, () => Response>>;

type Mode = keyof typeof ANSWERS;

describe("a page that is not the article", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;
  let mode: Mode = "good";
  let pages = 0;

  beforeAll(async () => {
    outside = await outsideServer((path) =>
      path.endsWith(".png") ? new Response(null, { status: 404 }) : ANSWERS[mode](),
    );
    instance = await Instance.start();
    await instance.setUp();
  });

  beforeEach(() => {
    vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);
    vi.spyOn(instance.core.network, "request").mockImplementation(outside.network.request);
  });

  afterAll(async () => {
    await instance.close();
    await outside.stop();
  });

  const nextAddress = () => {
    pages += 1;

    return `https://example.com/page-${String(pages)}`;
  };

  const save = async (url: string, answer: Mode, sent: object = {}) => {
    mode = answer;

    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url,
      ...sent,
    });

    return instance.settledItem(item.id);
  };

  const savedArticle = async () => {
    const url = nextAddress();
    const item = await save(url, "good");

    await keepPassage(instance, item.id, PASSAGE);

    return { url, before: await instance.detail(item.id) };
  };

  const kept: ReadonlyArray<readonly [Mode, string]> = [
    ["wall", "wall"],
    ["tinyWall", "wall"],
    ["teaser", "wall"],
    ["script", "no-text"],
    ["large", "too-large"],
    ["short", "shorter"],
  ];

  it.each(kept)("keeps the whole saved article after %s and says %s", async (answer, result) => {
    const { url, before } = await savedArticle();
    const item = await save(url, answer);
    const after = await instance.detail(item.id);

    assert.equal(item.fetch, result);
    assert.deepEqual(
      [after.postText, after.title, after.author, after.highlights, after.digest],
      [before.postText, before.title, before.author, before.highlights, before.digest],
    );
    assert.equal(hasNotice(item), true);
    assert.match(itemNotice(item) ?? "", /Kept the saved text\./u);

    const again = await save(url, "good");

    assert.equal(again.fetch, "ok");
    assert.equal(hasNotice(again), false);
  });

  it("stores the shorter text only after the owner asks for it, and never a robot check", async () => {
    const { url, before } = await savedArticle();
    const replace = async (id: number, answer: Mode) => {
      mode = answer;
      await instance.read(
        "POST",
        `/api/items/${String(id)}/replace-text`,
        ItemResponseSchema,
        null,
      );

      return instance.settledItem(id);
    };

    const good = await save(url, "good");
    assert.equal(offersNewText(good), false);
    await replace(good.id, "short");
    assert.equal((await instance.detail(good.id)).postText, before.postText);

    assert.equal(offersNewText(await save(url, "short")), true);
    assert.equal((await replace(good.id, "wall")).fetch, "wall");
    assert.equal((await instance.detail(good.id)).postText, before.postText);

    await save(url, "short");

    const replaced = await replace(good.id, "short");

    assert.equal(replaced.fetch, "ok");
    assert.equal(replaced.title, "How to back up, shortened");
    assert.equal(replaced.lostHighlights, 1);
    assert.match(itemNotice(replaced) ?? "", /1 highlight lost its place/u);
  });

  it("keeps the article when the browser sends a sign-in page or a much shorter one", async () => {
    const { url, before } = await savedArticle();
    const signIn = await save(url, "good", {
      page: {
        title: "Sign in | Example",
        markdown: "Enter your address and password.\n\n".repeat(30),
      },
    });

    assert.equal(signIn.fetch, "wall");

    const shorter = await save(url, "good", {
      page: { title: "How to back up", markdown: `${ARTICLE}\n\n`.repeat(12) },
    });

    assert.equal(shorter.fetch, "sent-shorter");
    assert.equal(offersNewText(shorter), false);
    assert.equal((await instance.detail(shorter.id)).postText, before.postText);
  });

  const first: ReadonlyArray<readonly [Mode, string, boolean]> = [
    ["wall", "wall", false],
    ["tinyWall", "wall", false],
    ["script", "no-text", false],
    ["large", "too-large", false],
    ["forbidden", "status", false],
    ["teaser", "cut", true],
  ];

  it.each(first)(
    "says on the row that a first save of %s ended as %s",
    async (answer, result, text) => {
      const item = await save(nextAddress(), answer);

      assert.deepEqual([item.fetch, !item.linkOnly, hasNotice(item)], [result, text, true]);
      assert.notEqual(itemNotice(item), null);
      assert.notEqual(item.title, "Just a moment...");
    },
  );

  it("counts the pictures that could not be saved", async () => {
    const item = await save(nextAddress(), "pictures");

    assert.equal((await instance.detail(item.id)).picturesMissing, 1);
    assert.equal((await instance.detail((await savedArticle()).before.id)).picturesMissing, 0);
  });

  it("repairs a text whose file is lost, with whatever the page holds now", async () => {
    const { url, before } = await savedArticle();
    const key = `items/${String(before.id)}/post-text-1-0.md`;

    instance.database.exec(
      "update items set post_text = null, post_text_key = ? where id = ?",
      key,
      before.id,
    );
    rmSync(join(instance.databaseFile, "..", key), { force: true });
    assert.equal((await instance.detail(before.id)).textLost, true);

    const item = await save(url, "short");
    const after = await instance.detail(item.id);

    assert.deepEqual([item.fetch, after.textLost], ["ok", false]);
  });
});

describe("the look of a page", () => {
  const story = `${ARTICLE} `.repeat(60);

  it("never doubts a long text, whatever its title or words say", () => {
    assert.equal(pageLook({ title: "Access denied", text: story }), "article");
    assert.equal(
      pageLook({ title: "Sign in with less", text: `${story} Subscribe to continue reading.` }),
      "article",
    );
  });

  it("tells a sign-in page from a short text about signing in", () => {
    const text = `${ARTICLE} `.repeat(10);

    assert.equal(pageLook({ title: "Log in to Example", text }), "wall");
    assert.equal(pageLook({ title: "Sign in | Example", text }), "wall");
    assert.equal(pageLook({ title: "Signing in without a password", text }), "article");
    assert.equal(pageLook({ title: "Access denied no more", text }), "article");
  });
});
