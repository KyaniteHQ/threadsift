import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import {
  ItemDetailResponseSchema,
  ItemReadResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { Instance } from "./instance.ts";
import { connectBoth, createAgentToken, restJson, sameAsRest } from "./mcp-client.ts";
import type { Agents } from "./mcp-client.ts";
import { KEPT_ARTICLE, NOTE_BODY, NOTE_WORD, seedLibrary } from "./mcp-fixtures.ts";
import type { Library } from "./mcp-fixtures.ts";

const PAGE_SIZE = 50;

describe("an agent searches and reads Items through /mcp with the same answers as the HTTP API", () => {
  let instance: Instance;
  let agents: Agents;
  let library: Library;

  const sameSearch = (query: string, args: Record<string, string>) =>
    sameAsRest(instance, agents, `/api/items${query}`, "search", args);

  const sameRead = async (id: number) =>
    ItemDetailResponseSchema.parse(
      await sameAsRest(instance, agents, `/api/items/${String(id)}`, "read", { id }),
    ).item;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    agents = await connectBoth(instance, await createAgentToken(instance, "mcp tools"));
    library = await seedLibrary(instance);
    instance.database.exec(
      "insert into related_items (item_id, related_id, position, reason) values (?, ?, 1, 'Shared reference'), (?, ?, 0, 'Same subject')",
      library.keptId,
      library.lostId,
      library.keptId,
      library.threadId,
    );
  });

  afterAll(async () => {
    await agents.legacy.close();
    await agents.modern.close();
    await instance.close();
  });

  it("answers search with the Items, counts and filters of GET /api/items", async () => {
    const everything = ItemReadResponseSchema.parse(await sameSearch("", {}));

    assert.notEqual(everything.counts, undefined);

    await sameSearch(`?q=${NOTE_WORD}`, { q: NOTE_WORD });
    await sameSearch("?source=reddit", { source: "reddit" });
    await sameSearch("?source=x&sort=posted-newest", { source: "x", sort: "posted-newest" });
    await sameSearch("?topic=databases&tag=SQLite", { topic: "databases", tag: "SQLite" });
    await sameSearch(`?url=${encodeURIComponent(KEPT_ARTICLE)}`, { url: KEPT_ARTICLE });

    const byNote = ItemReadResponseSchema.parse(
      await restJson(instance, `/api/items?q=${NOTE_WORD}`),
    );

    assert.deepEqual(
      byNote.items.map(({ id }) => id),
      [library.keptId],
    );
  });

  it("pages search with the cursor of GET /api/items and sends no counts on a later page", async () => {
    const first = ItemReadResponseSchema.parse(await sameSearch("", {}));

    assert.equal(first.items.length, PAGE_SIZE);
    assert.notEqual(first.next, null);

    const second = ItemReadResponseSchema.parse(
      await sameSearch(`?cursor=${String(first.next)}`, { cursor: first.next ?? "" }),
    );

    assert.equal(second.counts, undefined);
    assert.equal(second.next, null);
    assert.equal(first.items.length + second.items.length, library.fillerIds.length + 3);
  });

  it("reads an Item with its Digest, Highlights and Note as GET /api/items/:id does", async () => {
    const item = await sameRead(library.keptId);

    assert.equal(item.digest?.summary.startsWith("Use the online backup command"), true);
    assert.deepEqual(
      item.related.map(({ id }) => id),
      [library.threadId, library.lostId],
    );
    assert.equal(item.note.body, NOTE_BODY);
    assert.deepEqual(
      item.highlights.items.map(({ status }) => status),
      ["attached"],
    );
  });
});
