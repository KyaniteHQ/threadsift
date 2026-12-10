import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { botInstance } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { hopThreadOf, toolsOf } from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const STRANDED = 45;

const ItemId = z.object({ item_id: z.number() });

async function strandedItems(instance: Instance, count: number): Promise<ReadonlyArray<number>> {
  const tools = toolsOf(instance);
  const ids: Array<number> = [];

  await inOrder(
    Array.from({ length: count }, (_, index) => `stranded${String(index)}`),
    async (slug) => {
      const { item } = await tools.paste(redditAddressOf(slug), hopThreadOf(slug, {}));

      ids.push(item.id);
    },
  );

  return ids;
}

function digestJobItems(instance: Instance): ReadonlyArray<number> {
  return instance.database
    .rows(ItemId, "select item_id from jobs where kind = 'digest' order by item_id")
    .map(({ item_id: id }) => id);
}

describe("the sweep opens Digest jobs for Items that have a Digest source and no Digest, a few at a time, oldest first, while Grok Bot is the Provider", () => {
  it("opens 20 jobs a sweep for the oldest Items first until none is left", async () => {
    const instance = await botInstance();

    try {
      const ids = await strandedItems(instance, STRANDED);

      assert.deepEqual(digestJobItems(instance), []);

      instance.database.exec("update grok_bot_settings set use_as_provider = 1 where id = 1");

      await nextSweep(instance);
      assert.deepEqual(digestJobItems(instance), ids.slice(0, 20));

      await nextSweep(instance);
      assert.deepEqual(digestJobItems(instance), ids.slice(0, 40));

      await nextSweep(instance);
      assert.deepEqual(digestJobItems(instance), ids);
    } finally {
      await instance.close();
    }
  });

  it("opens nothing while a model Provider is saved and Grok Bot is not chosen", async () => {
    const instance = await botInstance();

    try {
      await strandedItems(instance, 1);

      instance.database.exec(
        "insert into settings (id, provider, base_url, model, sealed_key) values (1, 'openrouter', 'https://openrouter.ai/api/v1', 'a-model', 'not-yet-active')",
      );

      await nextSweep(instance);

      assert.deepEqual(digestJobItems(instance), []);
    } finally {
      await instance.close();
    }
  });
});
