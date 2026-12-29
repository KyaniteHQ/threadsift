import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, it } from "vitest";

import { searchRebuiltAfter } from "../src/features/item/core/search-rebuilt-after.ts";
import { readPick, versionsHold, versionOf } from "../src/features/related/core/related-input.ts";
import { countedCalls } from "./database-calls.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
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
];

const relatedShown = async (instance: Instance) =>
  (await instance.detail(1)).related.map(({ title }) => title);

describe("every GET route of the served document", () => {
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
    assert.deepEqual(await relatedShown(instance), [`${WORDS} second`]);

    instance.database.exec(
      "update digests set generation = generation + 1 where item_id in (select item_id from digests where title like ?)",
      `${WORDS} %`,
    );

    const rebuilt = await searchRebuiltAfter(instance.core, 0);
    const [first, ...rest] = rebuilt?.writes ?? [];

    assert.ok(first !== undefined, "the search index is rebuilt over the planted state");
    await instance.core.db.batch([first, ...rest]);

    assert.deepEqual(await showing(), HISTORY);
    assert.deepEqual(await relatedShown(instance), ["A page"]);
    assert.match((await instance.detail(1)).postText ?? "", /live database/u);
  });
});

it("keeps a restored Digest ahead of its Item out of AI tasks until replaced", async (t) => {
  const source = await fresh(t);
  const a = await paste(source, "first", { title: "First" });
  const b = await paste(source, "second", { title: "Second" });
  const c = await paste(source, "third", { title: "Third" });
  const pick = await readPick(source.core.db, a);
  assert.ok(pick.kind === "read");
  const guards = (instance: Instance) =>
    instance.core.db.all(
      sql`select ${versionsHold({ source: versionOf(pick.source), sent: pick.candidates.map(versionOf) })}`,
    );
  assert.deepEqual(await guards(source), [[1]]);
  source.database.exec("update digests set generation = generation + 1 where item_id = ?", c);
  source.database.exec("update items set generation = generation + 1 where id = ?", b);
  const target = await fresh(t);
  await restoredVersion(target, await exportedZip(source));
  const { db } = target.core;
  const inputs = async () => {
    const related = await readPick(db, a);
    assert.ok(related.kind === "read");
    return {
      candidates: related.candidates.map(({ id }) => id).toSorted((left, right) => left - right),
      source: (await readPick(db, c)).kind,
      guards: await guards(target),
    };
  };
  assert.deepEqual(await inputs(), { candidates: [b], source: "absent", guards: [[0]] });
  assert.equal(await paste(target, "third", { title: "Replacement" }), c);
  assert.deepEqual(await inputs(), { candidates: [b, c], source: "read", guards: [[0]] });
});
