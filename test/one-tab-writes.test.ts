import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { ReadingProgress } from "../src/core/contract/reading-progress.ts";
import { CALM, everyOrder } from "./one-tab-orders.ts";
import { OneTab } from "./one-tab.ts";

const SEED = 20_261_223;

async function tabThatLostAPercent(percent: ReadingProgress): Promise<OneTab> {
  const tab = new OneTab({ ...CALM, moves: [percent, percent], loses: true });

  tab.moved();
  tab.saved("keep");
  tab.travelling[0]?.lose();
  await setImmediate();

  return tab;
}

describe("in any order of its events a tab stores the last press on a dot or says that it did not", () => {
  it("with presses alone, answered or lost", async () => {
    await everyOrder(SEED, { presses: 3 });
    await everyOrder(SEED, { presses: 3, loses: true });
  });

  it("with a mark from another browser, a replaced text and a replaced library", async () => {
    await everyOrder(SEED, { presses: 2, foreign: 1, loses: true });
    await everyOrder(SEED, { presses: 2, texts: 1, loses: true });
    await everyOrder(SEED, { presses: 2, restores: 1, loses: true });
  });

  it("with movements between the presses, and no movement made before a mark takes effect after it", async () => {
    await everyOrder(SEED, { presses: 2, moves: [40, 100] });
    await everyOrder(SEED, { presses: 2, moves: [100, 70], foreign: 1, loses: true });
    await everyOrder(SEED, { presses: 1, moves: [100, 70], texts: 1, loses: true });
  });
});

describe("in any order of its Reading progress writes a tab ends with the percent that the Instance holds", () => {
  it("when a write leaves while an earlier one is on its way", async () => {
    await everyOrder(SEED, { moves: [40, 70, 20] });
    await everyOrder(SEED, { moves: [40, 100, 20, 60] });
  });

  it("when a percent got no answer and the owner reaches it again", async () => {
    const tab = await tabThatLostAPercent(40);

    tab.moved();
    tab.saved("keep");
    tab.travelling[1]?.arrive();
    tab.travelling[1]?.answer();
    await setImmediate();
    assert.equal(tab.instance.now.percent, 40);
    assert.equal(tab.row().readingProgress, 40);
  });
});
