import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { storedItemKeys } from "./file-store-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { container } from "./reading-fixtures.ts";

const StoredSchema = z.object({ inline: z.number(), file: z.string().nullable() });

const PARAGRAPH = "The long post text of the page that the owner saved. ".repeat(200).trim();

const articleOf = (paragraphs: number) =>
  `<!doctype html><title>A page</title><article>${`<p>${PARAGRAPH}</p>`.repeat(paragraphs)}</article>`;

const written = (paragraphs: number) =>
  Array.from({ length: paragraphs }, () => PARAGRAPH).join("\n\n");

const ESCAPED = `<p>${`words |${"*_".repeat(60)}| and more `.repeat(100)}</p>`;

it("refuses a page whose text is over the size that Restore takes, and keeps the held text and no new file", async (t) => {
  const { instance } = await container(t);
  let page = articleOf(1);
  const site = await outsideServer(
    () => new Response(page, { headers: { "content-type": "text/html" } }),
  );

  t.onTestFinished(() => site.stop());
  vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

  const saved = async () => {
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: "https://example.com/grows",
    });

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };
  const before = await saved();

  page = `<!doctype html><title>A page</title><article>${ESCAPED.repeat(Math.floor((5 * 1024 * 1024 - 2000) / ESCAPED.length))}</article>`;

  const after = await saved();

  assert.equal(before.postText, written(1));
  assert.deepEqual([after.fetch, after.postText === before.postText], ["too-large", true]);
  assert.deepEqual(await storedItemKeys(instance), []);
});

it("stores a post text over 1,000,000 bytes as a file that the Reader shows whole, and a shorter one in the Item row", async (t) => {
  const { instance } = await container(t);
  const site = await outsideServer(
    (url) =>
      new Response(articleOf(url.endsWith("/long") ? 100 : 1), {
        headers: { "content-type": "text/html" },
      }),
  );

  t.onTestFinished(() => site.stop());
  vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

  const placed = async (path: string) => {
    const saved = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: `https://example.com/${path}`,
    });
    const { id } = saved.item;

    await instance.settledItem(id);

    const [stored] = instance.database.rows(
      StoredSchema,
      "select post_text is not null as inline, post_text_key as file from items where id = ?",
      id,
    );

    return { ...stored, text: (await instance.detail(id)).postText };
  };
  const [long, short] = [await placed("long"), await placed("short")];

  assert.ok(written(100).length > 1_000_000);
  assert.equal(long.inline, 0);
  assert.match(long.file ?? "", /^items\/\d+\/post-/u);
  assert.ok(long.text === written(100), "the Reader shows the whole text");
  assert.deepEqual(short, { inline: 1, file: null, text: written(1) });
});
