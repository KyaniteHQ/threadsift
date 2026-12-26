import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { imagesOf, storeImages } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { seedTopicItems } from "./pin-fixtures.ts";
import { seedProposal } from "./proposal-seed.ts";

const TOPICS = 52;
const ITEMS = 52;
const PROPOSALS = 53;
const LINES = 52;

const cursorOf = (next: string | null) => `?cursor=${encodeURIComponent(next ?? "")}`;

describe("the pages of a wiki that holds more than one page of Topics and of Items", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(TOPICS)}) insert into topics (id, key, name) select i, printf('topic %02d', i), printf('Topic %02d', i) from n`,
    );
    seedTopicItems(instance, { topicId: 1, from: 1, items: ITEMS });
    await storeImages(instance, imagesOf(2, 1, 1, 10));
  });

  afterAll(() => instance.close());

  it("lists every Topic once over two pages of the Index", async () => {
    const first = await instance.read("GET", "/api/topics", TopicIndexSchema);
    const second = await instance.read(
      "GET",
      `/api/topics${cursorOf(first.next)}`,
      TopicIndexSchema,
    );

    assert.deepEqual([first.topics.length, second.topics.length], [50, TOPICS - 50]);
    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.topics, ...second.topics].map(({ name }) => name),
      Array.from({ length: TOPICS }, (_, at) => `Topic ${String(at + 1).padStart(2, "0")}`),
    );
  });

  it("lists every open Proposal once over two pages, newest first", async () => {
    instance.database.exec(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(PROPOSALS)}) insert into tags (id, key, name) select i, 'tag ' || i, 'Tag ' || i from n`,
    );

    const ids = Array.from({ length: PROPOSALS - 1 }, (_, at) =>
      seedProposal(instance, "tag-merge", { fromTagId: at + 2, intoTagId: 1 }),
    );
    const first = await instance.read("GET", "/api/proposals", ProposalPageSchema);
    const second = await instance.read(
      "GET",
      `/api/proposals${cursorOf(first.next)}`,
      ProposalPageSchema,
    );

    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.proposals, ...second.proposals].map(({ id }) => id),
      ids.toReversed(),
    );
  });

  it("lists every entry of the Log once over two pages, newest first", async () => {
    instance.database.exec("delete from log_entries");
    instance.database.exec(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(LINES)}) insert into log_entries (id, action, at, path) select i, 'vault-file-skipped', i, i || '.md' from n`,
    );

    const first = await instance.read("GET", "/api/log", LogPageSchema);
    const second = await instance.read("GET", `/api/log${cursorOf(first.next)}`, LogPageSchema);

    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.entries, ...second.entries].map(({ id }) => id),
      Array.from({ length: LINES }, (_, at) => LINES - at),
    );
  });

  it("shows a Topic with the picture of an older Item when the newer ones have none", async () => {
    const { topics } = await instance.read("GET", "/api/topics", TopicIndexSchema);

    assert.equal(topics[0]?.itemId, 2);
    assert.ok(topics[0].image !== null);
  });

  it("lists every Item of a Topic once over two pages, newest first", async () => {
    const path = "/api/topics/topic%2001";
    const first = await instance.read("GET", path, TopicPageSchema);
    const second = await instance.read("GET", `${path}${cursorOf(first.next)}`, TopicPageSchema);

    assert.deepEqual([first.items.length, second.items.length], [50, ITEMS - 50]);
    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.items, ...second.items].map(({ id }) => id),
      Array.from({ length: ITEMS }, (_, at) => ITEMS - at),
    );
  });
});
