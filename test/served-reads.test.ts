import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it } from "vitest";

import { digests } from "../src/core/schema/schema.ts";
import { searchRebuiltAfter } from "../src/features/item/core/search-rebuilt-after.ts";
import { countedCalls } from "./database-calls.ts";
import { Instance } from "./instance.ts";
import { seededLibrary, servedReads } from "./served-reads.ts";
import type { ServedRead } from "./served-reads.ts";

const WORDS = "Zzzahead";

const ABSENT = "Qqqabsent";

const SESSION_AND_ONE_BATCH = 2;

const READ_IN_PARTS = [
  "GET /api/shelf",
  "GET /api/settings/reddit-account",
  "GET /api/reddit-account",
  "GET /api/settings/x",
  "GET /api/settings/x-api",
];

const UNANSWERED = [
  "/api/imports/x-bookmarks-marker",
  "/api/imports/{name}",
  "/api/export/{id}/download",
  "/api/proposals/{id}",
  "/api/files/items/{id}/{name}",
  "/api/settings/ai/openrouter/callback",
  "/api/ai-tasks/{id}",
];

const HISTORY = ["GET /api/log"];

describe("every GET route of the served document and every read-only tool", () => {
  let instance: Instance;
  let reads: ReadonlyArray<ServedRead>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    await seededLibrary(instance, WORDS);
    reads = await servedReads(instance, WORDS);
  });

  afterAll(() => instance.close());

  it("reads with the session and one batch", async () => {
    const inParts: Array<string> = [];
    const unanswered = new Set<string>();
    const answered = new Set<string>();

    for (const read of reads) {
      using counted = await countedCalls(instance);
      const { status } = await counted.during(read.answer);
      const made = counted.firstStatements().length;

      assert.ok(made > 0, `${read.name}: its calls are counted`);
      if (made > SESSION_AND_ONE_BATCH) inParts.push(read.name);
      if (read.path !== null) (status === 200 ? answered : unanswered).add(read.path);
    }

    assert.deepEqual(inParts, READ_IN_PARTS);
    assert.deepEqual(
      [...unanswered].filter((path) => !answered.has(path)),
      UNANSWERED,
    );
  });

  it("shows no Digest that is ahead of its Item", async () => {
    const misses = await servedReads(instance, ABSENT);
    const showing = async () => {
      const shown: Array<string> = [];

      for (const [at, read] of reads.entries()) {
        const [{ body }, miss] = await Promise.all([read.answer(), misses[at]?.answer()]);
        const searched = read.name.includes(WORDS);

        if (
          body.includes(`${WORDS} `) ||
          (searched && body.replaceAll(WORDS, ABSENT) !== miss?.body)
        ) {
          shown.push(read.name);
        }
      }

      return shown;
    };

    const current = await showing();

    for (const name of ["GET /api/items/1", "GET /api/items", "GET /api/highlights"]) {
      assert.ok(current.includes(name), `${name} shows a current Digest`);
    }

    await instance.core.db
      .update(digests)
      .set({ generation: sql`${digests.generation} + 1` })
      .where(eq(digests.itemId, 1));

    const rebuilt = await searchRebuiltAfter(instance.core, 0);
    const [first, ...rest] = rebuilt?.writes ?? [];

    assert.ok(first !== undefined, "the search index is rebuilt over the planted state");
    await instance.core.db.batch([first, ...rest]);

    assert.deepEqual(await showing(), HISTORY);
  });
});
