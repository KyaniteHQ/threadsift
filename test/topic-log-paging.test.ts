import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { LogPageSchema } from "../src/core/contract/log-contract.ts";
import { TopicListSchema } from "../src/core/contract/topic-list-contract.ts";
import { Instance } from "./instance.ts";

const TOPICS = 52;
const LINES = 52;

const cursorOf = (next: string | null) => `?cursor=${encodeURIComponent(next ?? "")}`;

describe("the pages of a library that holds more than one page of Topics and of Log entries", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${String(TOPICS)}) insert into topics (id, key, name) select i, printf('topic %02d', i), printf('Topic %02d', i) from n`,
    );
  });

  afterAll(() => instance.close());

  it("lists every Topic once over two pages", async () => {
    const first = await instance.read("GET", "/api/topics", TopicListSchema);
    const second = await instance.read(
      "GET",
      `/api/topics${cursorOf(first.next)}`,
      TopicListSchema,
    );

    assert.deepEqual([first.topics.length, second.topics.length], [50, TOPICS - 50]);
    assert.equal(second.next, null);
    assert.deepEqual(
      [...first.topics, ...second.topics].map(({ name }) => name),
      Array.from({ length: TOPICS }, (_, at) => `Topic ${String(at + 1).padStart(2, "0")}`),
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
});
