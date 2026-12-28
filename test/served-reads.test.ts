import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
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

const REFUSED = {
  "GET /api/imports/x-bookmarks-marker": 404,
  "GET /api/imports/x": 404,
  "GET /api/export/1/download": 404,
  "GET /api/files/items/1/x": 404,
  "GET /api/settings/ai/openrouter/callback": 303,
  "GET /api/ai-tasks/1": 403,
};

const HISTORY = ["GET /api/log"];

const SHOWN_CURRENT = [
  "GET /api/items",
  "GET /api/items/1",
  "GET /api/shelf",
  "GET /api/highlights",
  "GET /api/proposals",
  "GET /api/topics/databases",
  `MCP search {"q":"${WORDS}"}`,
  'MCP read {"id":1}',
];

const TopicSchema = z.object({
  overview: z.object({ cited: z.array(z.object({ id: z.number() })) }),
  disagreements: z.array(z.unknown()),
});

async function wikiShown(instance: Instance) {
  const topic = await instance.read("GET", "/api/topics/databases", TopicSchema);
  const { proposals } = await instance.read("GET", "/api/proposals", ProposalPageSchema);

  const { related } = await instance.detail(1);

  return {
    related: related.map(({ title }) => title),
    cited: topic.overview.cited.map(({ id }) => id),
    disagreements: topic.disagreements.length,
    proposals: proposals.map(({ kind }) => kind).toSorted(),
  };
}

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
    const refused: Array<readonly [string, number]> = [];

    for (const read of reads) {
      using counted = await countedCalls(instance);
      const { status } = await counted.during(read.answer);
      const made = counted.firstStatements().length;

      assert.ok(made > 0, `${read.name}: its calls are counted`);
      if (made > SESSION_AND_ONE_BATCH) inParts.push(read.name);
      if (status !== 200) refused.push([read.name, status]);
    }

    assert.deepEqual(Object.fromEntries(refused), REFUSED);
    assert.deepEqual(inParts, READ_IN_PARTS);
  });

  it("shows no Digest that is ahead of its Item", async () => {
    const misses = await servedReads(instance, ABSENT);
    const showing = async () => {
      const shown: Array<string> = [];
      const refused: Array<readonly [string, number]> = [];

      for (const [at, read] of reads.entries()) {
        const [{ status, body }, miss] = await Promise.all([read.answer(), misses[at]?.answer()]);
        const searched = read.name.includes(WORDS);

        if (status !== 200) refused.push([read.name, status]);
        assert.equal(miss?.status, status, read.name);

        if (
          body.includes(`${WORDS} `) ||
          (searched && body.replaceAll(WORDS, ABSENT) !== miss?.body)
        ) {
          shown.push(read.name);
        }
      }

      assert.deepEqual(Object.fromEntries(refused), REFUSED);

      return shown;
    };

    const current = await showing();

    assert.deepEqual(
      SHOWN_CURRENT.filter((name) => !current.includes(name)),
      [],
    );
    assert.deepEqual(await wikiShown(instance), {
      related: [`${WORDS} second`],
      cited: [1, 4],
      disagreements: 2,
      proposals: ["highlight-lost", "items-disagree", "items-disagree"],
    });

    instance.database.exec(
      "update digests set generation = generation + 1 where item_id in (select item_id from digests where title like ?)",
      `${WORDS} %`,
    );

    const rebuilt = await searchRebuiltAfter(instance.core, 0);
    const [first, ...rest] = rebuilt?.writes ?? [];

    assert.ok(first !== undefined, "the search index is rebuilt over the planted state");
    await instance.core.db.batch([first, ...rest]);

    assert.deepEqual(await showing(), HISTORY);
    assert.deepEqual(await wikiShown(instance), {
      related: ["A page"],
      cited: [],
      disagreements: 0,
      proposals: ["highlight-lost"],
    });
    assert.match((await instance.detail(1)).postText ?? "", /live database/u);
  });
});
