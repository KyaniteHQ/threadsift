import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { array, assert as checkProperty, asyncProperty, constantFrom } from "fast-check";

import { enterDatabase, forgetLibraryEntries } from "../web/src/database-storage.ts";
import { openingOf, rememberedItem } from "../web/src/remembered-item.ts";
import { freshStorage, refused } from "./browser-storage.ts";

const LIBRARY = "one";
const [X, Y, Z] = [7, 8, 9];

const enter = (database: string, startedAt = Date.now()) =>
  enterDatabase({ database, startedAt, arrivedAt: startedAt }, () => true);

async function browser(): Promise<Storage> {
  const { local } = freshStorage();

  await enter(LIBRARY);

  return local;
}

const valuesOf = (local: Storage) =>
  Object.keys(local).map((key) => `${key}=${local.getItem(key) ?? ""}`);

const reads = (id: number): void => {
  openingOf(LIBRARY, id).acted();
};

describe("the Item last read in this browser", () => {
  it("is the one of the last action of any tab, and a late fit of an earlier opening replaces none", async () => {
    await checkProperty(
      asyncProperty(
        array(constantFrom(X, Y, Z), { maxLength: 2 }),
        array(constantFrom(X, Y, Z), { maxLength: 4 }),
        async (before, during) => {
          const local = await browser();

          for (const id of before) reads(id);

          const opening = openingOf(LIBRARY, X);

          for (const id of during) reads(id);

          const stored = valuesOf(local);

          opening.fitted();
          assert.equal(rememberedItem(LIBRARY), during.at(-1) ?? X);

          if (during.length > 0) assert.deepEqual(valuesOf(local), stored);
        },
      ),
      { seed: 20_261_223, numRuns: 400 },
    );
  });

  it("is none in a new browser, for another library, after a sign-out and for a value it did not write", async () => {
    const local = await browser();

    assert.equal(rememberedItem(LIBRARY), null);
    reads(X);
    assert.equal(rememberedItem(LIBRARY), X);
    assert.equal(rememberedItem("two"), null);

    for (const key of Object.keys(local)) {
      if (local.getItem(key)?.startsWith(`${String(X)}.`) === true) local.setItem(key, "-1.5");
    }

    assert.equal(rememberedItem(LIBRARY), null);
    reads(X);
    await forgetLibraryEntries(() => true);
    assert.equal(rememberedItem(LIBRARY), null);
    reads(X);
    assert.equal(rememberedItem(LIBRARY), null, "a tab that is still open after the sign-out");
  });

  it("goes when another library enters the browser", async () => {
    const local = await browser();

    reads(X);
    await enter("two", Date.now() + 1);
    assert.ok(!valuesOf(local).some((value) => value.includes(`=${String(X)}.`)));
  });

  it("is none without storage, and the Reader goes on", async () => {
    await browser();
    refused.add("setItem");
    reads(X);
    openingOf(LIBRARY, Y).fitted();
    assert.equal(rememberedItem(LIBRARY), null);
  });
});
