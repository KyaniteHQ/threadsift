import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";

import {
  ItemResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { markdownWords, pageLook } from "../src/core/contract/page-look.ts";
import { hasNotice, itemNotice, offersNewText } from "../web/src/paste/paste-card.ts";
import { itemTextAt, postTextKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";
import { DIGEST } from "./supplied-digest-fixtures.ts";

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
  dense: () =>
    page("How to back up", `${paragraphs(ARTICLE, 40)}${"<img src='/p.png'>".repeat(5001)}`),
  forbidden: () => page("Forbidden", "no", 403),
  pictures: () =>
    page(
      "Pictures",
      `${paragraphs(ARTICLE, 40)}<img src="https://example.com/lost.png" alt="A map">`,
    ),
} satisfies Readonly<Record<string, () => Response>>;

type Mode = keyof typeof ANSWERS;

const lookOf = (title: string, text: string) => pageLook({ title, text, words: 200 });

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
    ["dense", "too-large"],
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

  it("keeps the Digest when the page sent with a new one is refused", async () => {
    const url = nextAddress();
    const { id } = await save(url, "good", { digest: DIGEST });
    const digestOf = async () => (await instance.detail(id)).digest?.keyPoints;

    await until("the Digest is stored", digestOf, (points) => points !== undefined);
    await save(url, "good", {
      page: {
        title: "Sign in | Example",
        markdown: "Enter your address and password.\n\n".repeat(30),
      },
      digest: { ...DIGEST, keyPoints: ["The page asks for a password."] },
    });

    assert.deepEqual(await digestOf(), DIGEST.keyPoints);
  });

  const first: ReadonlyArray<readonly [Mode, string, boolean]> = [
    ["wall", "wall", false],
    ["tinyWall", "wall", false],
    ["script", "no-text", false],
    ["large", "too-large", false],
    ["dense", "too-large", false],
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
    itemTextAt(instance, before.id, postTextKey(before.id));
    assert.equal((await instance.detail(before.id)).textLost, true);

    const item = await save(url, "short");
    const after = await instance.detail(item.id);

    assert.deepEqual([item.fetch, after.textLost], ["ok", false]);
  });
});

describe("the look of a page", () => {
  const short = `${ARTICLE} `.repeat(20);

  it("never doubts a long text, whatever its title or words say", () => {
    const story = `${ARTICLE} `.repeat(60);

    assert.equal(lookOf("Access denied", story), "article");
    assert.equal(lookOf("A story", `${story} Subscribe to continue reading.`), "article");
  });

  it.each([
    "Just a moment...",
    "Attention Required! | Cloudflare",
    "Checking your browser before accessing example.com",
    "Access Denied",
    "429 Too Many Requests",
    "Verify you’re human",
    "Verify You’re Human",
    "Sign in | Example",
    "Sign in - Example",
    "Sign in to GitHub · GitHub",
    "Log in to Example",
    "GİRİŞ YAP | Example",
    "Making sure you're not a bot!",
    "Checking you are not a bot",
    "JavaScript is disabled",
  ])("takes a short page with the title %s for a wall", (title) => {
    assert.equal(lookOf(title, short), "wall");
  });

  it.each([
    "Security checklist before you deploy",
    "Security checks in CI",
    "Just a moment of silence",
    "Human verification in peer review",
    "Client challenges in consulting",
    "Attention required: the 2.4 upgrade",
    "Log in to your servers without passwords",
    "Sign up to the beta",
    "429 Too Many Requests: how to handle it",
    "Signing in without a password",
    "Login-free apps",
    "Checking you are not a botanist",
    "JavaScript is disabled: what still works",
  ])("takes a short article with the title %s for an article", (title) => {
    assert.equal(lookOf(title, short), "article");
  });

  it("counts the words of a page without spaces as the Instance does", () => {
    assert.equal(markdownWords("保存した記事".repeat(20)), 120);
  });
});
