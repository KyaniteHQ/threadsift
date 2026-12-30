import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { candidateDigests } from "../src/features/related/core/related-input.ts";
import { nextSweep } from "./claim-fixtures.ts";
import { Instance } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";

const MOST = 20;

async function candidateIds(...read: Parameters<typeof candidateDigests>) {
  const candidates = await candidateDigests(...read);

  return candidates.map(({ id }) => id);
}

describe("the candidates for the Related Items of an Item", () => {
  let instance: Instance;
  let source: number;
  let named: ReadonlyArray<number>;
  let neighbours: ReadonlyArray<number>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const [first, ...others] = await pasteInOrder(instance, [
      ["source", { title: "Quasar", topic: "Stars", keyPoints: ["Alone."] }],
      ["elsewhere", { title: "Quasar", topic: "Rocks", keyPoints: ["Alone."] }],
      ["both", { title: "Quasar", topic: "Stars", keyPoints: ["Alone."] }],
      ...Array.from(
        { length: MOST },
        (_, at) =>
          [
            `near-${String(at)}`,
            { title: `Near ${String(at)}`, topic: "Stars", keyPoints: ["Alone."] },
          ] as const,
      ),
    ]);

    assert.ok(first !== undefined);
    source = first;
    named = others.slice(0, 2);
    neighbours = others.slice(2);
    await nextSweep(instance);
  });

  afterAll(() => instance.close());

  it("are the matching Items first, then the newest of the same Topic, each once and 20 in all", async () => {
    const ids = await candidateIds(instance.core.db, source, ["quasar"]);

    assert.deepEqual(new Set(ids.slice(0, 2)), new Set(named));
    assert.deepEqual(ids.slice(2), neighbours.toReversed().slice(0, MOST - 2));
  });

  it("never hold the Item itself, even when it is the newest of its Topic", async () => {
    const newest = neighbours.at(-1) ?? source;
    const ids = await candidateIds(instance.core.db, newest, ["near"]);

    assert.equal(ids.includes(newest), false);
    assert.equal(new Set(ids).size, MOST);
  });

  it("are the newest of the same Topic when the Item has no term to look for", async () => {
    assert.deepEqual(
      await candidateIds(instance.core.db, source, []),
      neighbours.toReversed().slice(0, MOST),
    );
  });

  it("leave out an Item of the same Topic that has no Digest any more", async () => {
    const { db } = instance.core;
    const [newest = 0, ...older] = neighbours.toReversed();

    instance.database.exec("delete from digests where item_id = ?", newest);
    assert.deepEqual(await candidateIds(db, source, []), [...older, named[1]]);
  });

  it("are found by the title, the key points and the Tags of the Digest, best match first, and not by the page", async () => {
    const [weak, strong, point, tag] = await pasteInOrder(instance, [
      ["weak", { title: "Zebra beside many more words that say little", topic: "Beasts" }],
      ["strong", { title: "Zebra okapi", topic: "Beasts", keyPoints: ["Alone."] }],
      [
        "point",
        { title: "Plain", topic: "Beasts", keyPoints: ["One okapi walks past a tall tree."] },
      ],
      ["tag", { title: "Plain", topic: "Beasts", tags: ["tapir"] }],
      ["page", { title: "Plain", topic: "Beasts", pageTitle: "Zebra", postText: "An okapi." }],
    ]);

    await nextSweep(instance);

    const ids = async (...terms: ReadonlyArray<string>) => {
      const found = await candidateIds(instance.core.db, source, terms);

      return found.filter((id) => !neighbours.includes(id) && !named.includes(id));
    };

    assert.deepEqual((await ids("zebra", "okapi")).slice(0, 1), [strong]);
    assert.deepEqual(new Set(await ids("zebra", "okapi")), new Set([strong, weak, point]));
    assert.deepEqual(await ids("tapir"), [tag]);
  });
});
