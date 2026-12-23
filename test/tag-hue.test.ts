import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { tagHue } from "../web/src/tag-hue.ts";

const COLORS = new Map([
  ["databases", 0],
  ["keyboards", 4],
  ["local-first", 6],
  ["home servers", 7],
  ["node.js", 5],
  ["日本語", 7],
]);

describe("the colour of a Topic", () => {
  it("is the same one of the eight for a Topic key in every browser and on every load", () => {
    assert.deepEqual(new Map([...COLORS.keys()].map((key) => [key, tagHue(key)])), COLORS);
  });

  it("is the same for each spelling of one Topic", () => {
    const names = ["Straße", "STRASSE", " strasse "];

    assert.equal(new Set(names.map((name) => tagHue(catalogKey(name)))).size, 1);
  });

  it("reaches all eight", () => {
    const reached = new Set(Array.from({ length: 64 }, (_, at) => tagHue(`topic ${String(at)}`)));

    assert.deepEqual(reached, new Set([0, 1, 2, 3, 4, 5, 6, 7]));
  });
});
