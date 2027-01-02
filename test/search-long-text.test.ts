import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { describe, it } from "vitest";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { items } from "../src/core/schema/schema.ts";
import { countedCalls } from "./database-calls.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { container, indexed, storedItem } from "./reading-fixtures.ts";

const SESSION_AND_ONE_BATCH = 2;

const LAST = "The zebrafinch sings at the café.";

const longer = (characters: number) => `${"Plain words.\n\n".repeat(characters / 14)}${LAST}`;

async function searched(instance: Instance, query: string) {
  using counted = await countedCalls(instance);
  const found = await counted.during(() =>
    instance.read("GET", `/api/v1/items?q=${query}`, ItemListResponseSchema),
  );

  return {
    lines: found.items.map(({ match }) => match?.text),
    calls: counted.firstStatements().length,
  };
}

describe("a search that finds a word in a long text", () => {
  it.for([
    ["of 65,000 characters", 65_000],
    ["that the index keeps in parts", 700_000],
  ] as const)("shows its line in a text %s", async ([, characters], t) => {
    const { instance } = await container(t);

    await storedItem(instance.core.db, { postText: longer(characters) });
    await indexed(instance);

    assert.deepEqual((await searched(instance, "zebrafinch")).lines, [LAST]);
    assert.deepEqual((await searched(instance, "cafe")).lines, [LAST]);
  });

  it("costs one call more, and a page of short texts none", async (t) => {
    const { instance } = await container(t);

    await storedItem(instance.core.db, { postText: "A short wombat." });
    await storedItem(instance.core.db, { postText: longer(65_000) });
    await storedItem(instance.core.db, { postText: longer(65_000) });
    await indexed(instance);

    assert.equal((await searched(instance, "wombat")).calls, SESSION_AND_ONE_BATCH);
    assert.deepEqual(await searched(instance, "zebrafinch"), {
      lines: [LAST, LAST],
      calls: SESSION_AND_ONE_BATCH + 1,
    });
  });

  it("reads the best matches first and stops at its limit of bytes", async (t) => {
    const { instance } = await container(t);

    await inOrder(Array.from({ length: 12 }), async () => {
      const id = await storedItem(instance.core.db, { postText: longer(400_000) });

      await indexed(instance, eq(items.id, id));
    });

    const { lines } = await searched(instance, "zebrafinch");
    const shown = lines.filter((line) => line === LAST).length;

    assert.equal(lines.length, 12);
    assert.ok(shown > 0 && shown < 12, String(shown));
    assert.deepEqual(lines.slice(shown), Array.from({ length: 12 - shown }).fill(null));
  });
});
