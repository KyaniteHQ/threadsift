import { describe, it } from "node:test";

import { everyOrder } from "./one-tab-orders.ts";

const SEED = 20_261_223;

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
});
