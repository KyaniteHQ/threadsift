import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import { array, assert as checkProperty, asyncProperty, constantFrom } from "fast-check";

import { enterDatabase, forgetLibraryEntries } from "../web/src/database-storage.ts";
import { libraryShelf } from "../web/src/library-shelf.ts";
import { createReadingRecord } from "../web/src/reading-record.ts";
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

const reading = (id: number) =>
  createReadingRecord(
    () => ({ database: LIBRARY, revision: 1, itemRevision: 1 }),
    { keep: () => {}, flush: () => {} },
    openingOf(LIBRARY, id),
  );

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

  for (const how of ["keep", "flush"] as const) {
    it(`is the one moved last, also when a ${how} stores an earlier movement of another tab later`, async () => {
      await browser();

      const [first, second] = [reading(X), reading(Y)];

      first.moved(40);
      second.moved(50);
      second.flush();
      first[how]();
      assert.equal(rememberedItem(LIBRARY), Y);

      first.moved(30);
      assert.equal(rememberedItem(LIBRARY), X);
    });
  }

  it("is not replaced by a late fit after a movement in another tab that began before the opening", async () => {
    await browser();

    const first = reading(X);

    first.moved(40);

    const late = reading(Y);

    first.moved(41);
    late.fits();
    assert.equal(rememberedItem(LIBRARY), X);
  });

  it("is one that fits also when another tab opened an Item meanwhile and did nothing in it", async () => {
    await browser();
    reads(Z);

    const short = reading(X);

    reading(Y);
    short.fits();
    assert.equal(rememberedItem(LIBRARY), X);
  });

  it("is not replaced by a late fit whose opening could not be stored", async () => {
    await browser();

    const first = reading(X);

    first.moved(40);
    refused.add("setItem");

    const late = reading(Y);

    refused.clear();
    first.moved(41);
    late.fits();
    assert.equal(rememberedItem(LIBRARY), X);

    late.moved(10);
    assert.equal(rememberedItem(LIBRARY), Y);
  });

  it("is written once for each opening and first movement, however far the owner scrolls", async () => {
    const local = await browser();
    const written: Array<string> = [];
    const watch = () => {
      const value = valuesOf(local).find((each) => each.includes(".reading.")) ?? "";

      if (written.at(-1) !== value) written.push(value);
    };
    const first = reading(X);

    for (let percent = 1; percent <= 40; percent += 1) {
      first.moved(percent);
      watch();
    }
    assert.equal(written.length, 1);

    const second = reading(Y);

    watch();
    assert.equal(rememberedItem(LIBRARY), X, "an opening changes no Item");
    first.moved(41);
    watch();
    second.fits();
    watch();
    assert.equal(rememberedItem(LIBRARY), X);
    assert.equal(written.length, 3);
    second.moved(10);
    second.moved(20);
    watch();
    assert.equal(rememberedItem(LIBRARY), Y);
    assert.equal(written.length, 4);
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

  it("is what the Shelf asks to continue, and without storage the Shelf asks for no Item", async (t) => {
    const asked: Array<string> = [];

    t.mock.method(globalThis, "fetch", (path: string) => {
      asked.push(path);

      return Promise.resolve(new Response(null, { status: 503 }));
    });

    const shelf = libraryShelf({ name: LIBRARY, viewer: "owner", recheck: () => {} }, () => []);

    await browser();
    refused.add("setItem");
    reads(X);
    shelf.read();
    refused.clear();
    reads(X);
    shelf.read();
    assert.deepEqual(asked, ["/api/shelf", `/api/shelf?reading=${String(X)}`]);
    await setImmediate();
  });

  it("is none without storage, and the Reader goes on", async () => {
    await browser();
    refused.add("setItem");
    reads(X);
    openingOf(LIBRARY, Y).fitted();
    assert.equal(rememberedItem(LIBRARY), null);
  });
});
