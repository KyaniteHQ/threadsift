import assert from "node:assert/strict";

import type { TestContext } from "vitest";
import { describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { countedCalls } from "./database-calls.ts";
import { pageOf } from "./highlights-page-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste, SAVED_REPLY, SAVED_THREAD } from "./library-fixtures.ts";
import { highlightPath, notePassage } from "./passage-fixtures.ts";
import { container, indexed, storedItem } from "./reading-fixtures.ts";
import { reply, thread } from "./x-thread-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

const EXACT = String.raw`Let $\{a_1\}$ be`;

const SAVED = "Let ${a_1}$ be";

const POST_TEXT = `${EXACT} the variance.`;

const SESSION_AND_ONE_BATCH = 2;

const TOO_LONG = 40_000;

async function shownIn(instance: Instance) {
  const { entries } = await pageOf(instance);
  const { items } = await instance.read("GET", "/api/v1/items", ItemListResponseSchema);
  const found = await instance.read("GET", "/api/v1/items?q=let", ItemListResponseSchema);

  return {
    page: entries.map(({ text }) => text),
    cover: items.map(({ highlightLine }) => highlightLine),
    found: found.items.map(({ highlightLine }) => highlightLine),
  };
}

const everywhere = (text: string) => ({ page: [text], cover: [text], found: [text] });

async function markedIn(t: TestContext, postText: string) {
  const { instance } = await container(t);
  const id = await storedItem(instance.core.db, { title: "Noise", postText });

  await indexed(instance);
  await marked(instance, id, postText, SAVED);

  return { instance, id };
}

async function callsOf(instance: Instance, path: string): Promise<number> {
  using counted = await countedCalls(instance);
  const { status } = await counted.during(() => instance.send("GET", path));

  assert.equal(status, 200);

  return counted.firstStatements().length;
}

describe("a Highlight with a formula outside the Reader", () => {
  it("shows the exact formula, and the Reader still gets the saved quote", async (t) => {
    const { instance, id } = await markedIn(t, POST_TEXT);
    const { highlights } = await instance.detail(id);

    assert.deepEqual(await shownIn(instance), everywhere(EXACT));
    assert.equal(highlights.items.at(0)?.selector.exact, SAVED);
  });

  it("shows it in the match of a search that finds the Highlight", async (t) => {
    const { instance, id } = await markedIn(t, POST_TEXT);
    const [highlight] = (await instance.detail(id)).highlights.items;

    assert.ok(highlight !== undefined);
    await notePassage(instance, highlightPath(id, highlight.id), "a wombat remark");

    const { items } = await instance.read(
      "GET",
      "/api/v1/items?q=let+wombat",
      ItemListResponseSchema,
    );

    assert.deepEqual(
      items.map(({ match }) => match),
      [{ kind: "highlight", text: EXACT }],
    );
  });

  it("shows it from a comment on X, whose own text holds no formula", async (t) => {
    const { instance } = await container(t);
    const post = { id: "1000000000000003000", author: "asker", text: POST_TEXT };
    const remark = reply(BigInt(SAVED_REPLY), post.id, { author: "replier", text: POST_TEXT });
    const id = await paste(instance, "thread", {
      title: "A thread",
      url: SAVED_THREAD.url,
      kept: [SAVED_REPLY],
      content: JSON.stringify(thread([remark], post)),
    });

    await marked(instance, id, POST_TEXT, SAVED, SAVED_REPLY);

    assert.deepEqual(await shownIn(instance), everywhere(EXACT));
  });

  it("keeps the saved quote when its place is gone or its text is too long to read", async (t) => {
    const { instance } = await markedIn(t, POST_TEXT);

    instance.database.exec("update highlights set status = 'gone', start = null");
    assert.deepEqual((await shownIn(instance)).page, [SAVED]);

    const long = await markedIn(t, `${POST_TEXT}\n\n${"word ".repeat(TOO_LONG / 5)}`);

    assert.deepEqual(await shownIn(long.instance), everywhere(SAVED));
  });

  it("costs one call more, and a page without a formula none", async (t) => {
    const paths = ["/api/highlights", "/api/v1/items", "/api/v1/items?q=let"];
    const { instance, id } = await markedIn(t, POST_TEXT);
    const [highlight] = (await instance.detail(id)).highlights.items;

    assert.ok(highlight !== undefined);
    await notePassage(instance, highlightPath(id, highlight.id), "let us pay $5, then $6");

    for (const path of paths) {
      assert.equal(await callsOf(instance, path), SESSION_AND_ONE_BATCH + 1, path);
    }

    instance.database.exec("update highlights set exact = 'Let a be'");
    await indexed(instance);

    for (const path of paths) {
      assert.equal(await callsOf(instance, path), SESSION_AND_ONE_BATCH, path);
    }
  });
});
