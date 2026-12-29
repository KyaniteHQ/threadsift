import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { botProviderInstance } from "./grok-bot-provider-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";

const SAVES = {
  "a thread sent with its replies": (instance: Instance) =>
    pastedThread(instance, "1000000000000001000"),
  "a page that the Extension read": (instance: Instance) =>
    paste(instance, "story", { title: "A story", noDigest: true, unsettled: true }),
} as const satisfies Readonly<Record<string, (instance: Instance) => Promise<number>>>;

const StoredJob = z.object({ state: z.string() });

const FetchResult = z.object({ fetch_result: z.string().nullable() });

describe("a saved link that has a Digest source gets a Digest job when Grok Bot is the Provider", () => {
  for (const [save, saved] of Object.entries(SAVES)) {
    it(save, async () => {
      const instance = await botProviderInstance();

      try {
        const id = await saved(instance);

        await until(
          `the fetch of Item ${String(id)} is ok`,
          () =>
            instance.database.rows(FetchResult, "select fetch_result from items where id = ?", id),
          ([stored]) => stored?.fetch_result === "ok",
        );

        const opened = instance.database.rows(
          StoredJob,
          "select state from jobs where kind = 'digest' and item_id = ?",
          id,
        );

        assert.equal(opened.length, 1);
        assert.equal((await instance.detail(id)).digestOutcome, "pending");
      } finally {
        await instance.close();
      }
    });
  }
});
