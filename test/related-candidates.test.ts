import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { candidateIds } from "../src/features/related/core/related-candidates.ts";
import { Instance } from "./instance.ts";
import { pasteInOrder } from "./library-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const MOST = 20;

describe("the candidates for the Related Items of an Item", () => {
  let instance: Instance;
  let source: number;
  let named: ReadonlyArray<number>;
  let neighbours: ReadonlyArray<number>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();

    const [first, ...others] = await pasteInOrder(instance, [
      ["source", { title: "Quasar", topic: "Stars", summary: "Alone." }],
      ["elsewhere", { title: "Quasar", topic: "Rocks", summary: "Alone." }],
      ["both", { title: "Quasar", topic: "Stars", summary: "Alone." }],
      ...Array.from(
        { length: MOST },
        (_, at) =>
          [
            `near-${String(at)}`,
            { title: `Near ${String(at)}`, topic: "Stars", summary: "Alone." },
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

    assert.ok(ids !== "indexing");
    assert.deepEqual(new Set(ids.slice(0, 2)), new Set(named));
    assert.deepEqual(ids.slice(2), neighbours.toReversed().slice(0, MOST - 2));
  });

  it("never hold the Item itself, even when it is the newest of its Topic", async () => {
    const newest = neighbours.at(-1) ?? source;
    const ids = await candidateIds(instance.core.db, newest, ["near"]);

    assert.ok(ids !== "indexing");
    assert.equal(ids.includes(newest), false);
    assert.equal(new Set(ids).size, MOST);
  });

  it("are the newest of the same Topic when the Item has no term to look for", async () => {
    assert.deepEqual(
      await candidateIds(instance.core.db, source, []),
      neighbours.toReversed().slice(0, MOST),
    );
  });
});
