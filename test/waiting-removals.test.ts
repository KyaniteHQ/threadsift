import assert from "node:assert/strict";

import { afterEach, describe, it, vi } from "vitest";
import type { TestContext } from "vitest";

import { newQueryClient } from "../web/src/store/queries.ts";
import { createWaitingRemovals } from "../web/src/store/waiting-removals.ts";
import { pageTimers, reachedBy } from "./deleting-page.ts";
import { until } from "./library-fixtures.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";
import { answers, instanceBefore, save, waitingLinks } from "./waiting-fixtures.ts";

const HOST = "gone.test";
const PRESSED = `https://${HOST}/pressed`;
const KEPT = `https://${HOST}/kept`;

async function removingPage(t: TestContext) {
  const { instance } = await instanceBefore(t, [HOST], () => answers(404));

  await save(instance, PRESSED);
  await save(instance, KEPT);
  await reachedBy(t, instance);

  const { timers } = pageTimers(t);
  const removals = createWaitingRemovals(instance.database.libraryName(), newQueryClient());

  return {
    removals,
    waiting: async () => (await waitingLinks(instance)).map(({ url }) => url).toSorted(),
    undoWindowEnds: () => {
      for (const run of Array.from(timers.values())) run();
      timers.clear();
    },
    sent: () =>
      until(
        "the answer of the removal",
        () => removals.removing().size,
        (size) => size === 0,
      ),
  };
}

describe("the removal of a Waiting link", () => {
  afterEach(closeMessages);

  it("waits for Undo, and never removes the link that the owner kept", async (t) => {
    const { removals, waiting, undoWindowEnds, sent } = await removingPage(t);

    removals.press(PRESSED);
    removals.press(KEPT);
    assert.deepEqual(shownTexts(), ["Removing “gone.test/pressed”", "Removing “gone.test/kept”"]);
    assert.deepEqual(await waiting(), [KEPT, PRESSED]);

    removals.keep(KEPT);
    undoWindowEnds();
    await sent();
    assert.deepEqual(await waiting(), [KEPT]);
    assert.deepEqual(shownTexts(), []);
  });

  it("goes out when the page closes, but not for the link that the owner kept", async (t) => {
    const { removals, waiting, sent } = await removingPage(t);
    const send = vi.spyOn(globalThis, "fetch");

    removals.press(KEPT);
    removals.keep(KEPT);
    removals.press(PRESSED);
    removals.pageHides();
    assert.deepEqual(
      send.mock.calls.map(([, init]) => init?.keepalive),
      [true],
    );
    await sent();
    assert.deepEqual(await waiting(), [KEPT]);
  });

  it("ends when the owner saves the same link again", async (t) => {
    const { removals, waiting, undoWindowEnds, sent } = await removingPage(t);

    removals.press(PRESSED);
    removals.keepSaved([`${PRESSED}?utm_source=mail`]);
    undoWindowEnds();
    await sent();
    assert.deepEqual(await waiting(), [KEPT, PRESSED]);
  });
});
