import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import {
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { PageReadTimeout } from "../src/core/kernel/page-read-timeout.ts";
import { fetcherFile } from "./fetcher-record.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { keepPassage } from "./lost-highlight-fixtures.ts";

interface Supplied {
  readonly page?: Json;
}

const PLUGIN_LIST = ["first.mts", "flaky.mts"].map((name) => fetcherFile(name)).join(",");

describe("a self-hoster's fetcher plug-in reads the links it claims, and only those", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ fetchers: PLUGIN_LIST });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const paste = (url: string, supplied: Supplied = {}) =>
    instance.read("POST", "/api/items", SavedItemResponseSchema, { url, ...supplied });

  const pasted = async (url: string, supplied: Supplied = {}) => {
    const { item } = await paste(url, supplied);

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };

  it("publishes the text a plug-in returns as an Article, found by search and shown in the Reader", async () => {
    const reader = await pasted("https://first.test/guide");

    assert.equal(reader.fetch, "ok");
    assert.equal(reader.kind, "article");
    assert.equal(reader.postText?.includes("FIRSTMARKER"), true);
    assert.equal(reader.title, "From the first plug-in");

    const found = await instance.read("GET", "/api/items?q=FIRSTMARKER", ItemReadResponseSchema);

    assert.deepEqual(
      found.items.map(({ id }) => id),
      [reader.id],
    );
  });

  it("saves the text of an Article whose words were not counted in time", async () => {
    const count = vi
      .spyOn(instance.core.pages, "words")
      .mockRejectedValueOnce(new PageReadTimeout());

    const reader = await pasted("https://first.test/uncounted");

    assert.equal(count.mock.calls.length, 1);
    count.mockRestore();
    assert.equal(reader.fetch, "ok");
    assert.equal(reader.postText?.includes("FIRSTMARKER"), true);
  });

  it("keeps the body, the Highlight and the Note of an Item when a plug-in fails on a refresh", async () => {
    const first = await pasted("https://flaky.test/doc");

    await keepPassage(instance, first.id, "returned its text");
    await instance.read("PUT", `/api/items/${String(first.id)}/note`, NoteResponseSchema, {
      body: "Kept across a failed refresh",
      revision: first.note.revision,
    });

    const refreshed = await pasted("https://flaky.test/doc");

    assert.equal(refreshed.id, first.id);
    assert.equal(refreshed.fetch, "unreadable");
    assert.equal(refreshed.postText, first.postText);
    assert.deepEqual(
      refreshed.highlights.items.map(({ status }) => status),
      ["attached"],
    );
    assert.equal(refreshed.note.body, "Kept across a failed refresh");
  });
});
