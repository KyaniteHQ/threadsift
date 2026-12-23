import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asyncProperty, constantFrom, assert as holds } from "fast-check";

import { FIRST, SECOND, inTurn, orders } from "./delete-orders.ts";
import { DeletingTab } from "./deleting-tab.ts";

describe("a delete with Undo", () => {
  it("deletes only the Item it was pressed on, says what became of it, and ends, in every order of answers, sleep, writes and sign-ins", async () => {
    await holds(
      asyncProperty(constantFrom(0, -5000, -20_000), orders, async (ahead, steps) => {
        const tab = new DeletingTab(ahead);

        await inTurn(tab, steps);
        await tab.pass(100_000);
        tab.check();
        assert.ok(
          tab.presses.every(({ end }) => end !== null),
          "a delete without an end",
        );
        for (const { arrive } of tab.travelling) arrive();
      }),
      { seed: 20_261_223, numRuns: 5000 },
    );
  });

  it("is never sent after an Undo a millisecond before the 8 seconds end, and is sent at their end without one", async () => {
    const tab = new DeletingTab();

    tab.press(FIRST);
    await tab.pass(7999);
    assert.equal(tab.hidden(FIRST), "waiting");
    tab.keep(FIRST);
    assert.equal(tab.hidden(FIRST), undefined);
    await tab.pass(60_000);
    assert.equal(tab.travelling.length, 0);

    tab.press(FIRST);
    await tab.pass(8000);
    assert.equal(tab.hidden(FIRST), "sending");
    tab.keep(FIRST);
    assert.equal(tab.hidden(FIRST), "sending", "an Undo after the send");
    assert.equal(tab.travelling.length, 1);
  });

  it("is sent when its timer fires 10 seconds late, and cancelled a millisecond later", async () => {
    const [inTime, late] = [new DeletingTab(), new DeletingTab()];

    inTime.press(FIRST);
    late.press(FIRST);
    await inTime.sleep(18_000);
    await late.sleep(18_001);
    assert.equal(inTime.hidden(FIRST), "sending");
    assert.equal(late.hidden(FIRST), undefined);
    assert.deepEqual(late.said, ["waiting 4", "asleep 4"]);
  });

  it("asks again 10 seconds after the first request, a last time 2 seconds after the deadline, and then says that it does not know", async () => {
    const tab = new DeletingTab();
    const sentAfter = async (ms: number) => {
      await tab.pass(ms - 1);

      const before = tab.travelling.length;

      await tab.pass(1);

      return [before, tab.travelling.length];
    };

    tab.press(FIRST);
    assert.deepEqual(await sentAfter(8000), [0, 1]);
    assert.deepEqual(await sentAfter(10_000), [1, 2]);
    assert.deepEqual(await sentAfter(22_000), [2, 3]);
    await tab.pass(10_000);
    assert.deepEqual(tab.said, ["waiting 4", "sending 4", "checking 4", "checking 4", "unknown 4"]);
    assert.equal(tab.hidden(FIRST), undefined);
  });

  it("skips the second request once the deadline has passed", async () => {
    const tab = new DeletingTab();

    tab.press(FIRST);
    await tab.pass(8000);
    tab.travelling[0]?.lose();
    await tab.pass(0);
    tab.stalls(31_000);
    await tab.pass(999);
    assert.equal(tab.travelling.length, 1);
    await tab.pass(1);
    assert.equal(tab.travelling.length, 2);
  });

  it("believes a refusal only when every request was answered", async () => {
    const tab = new DeletingTab();

    tab.instance.oldRelease = true;
    tab.press(FIRST);
    await tab.pass(8000);
    tab.served(0);
    await tab.pass(0);
    assert.deepEqual(tab.said, ["waiting 4", "sending 4", "failed 4", "silent 4", "no-route"]);

    tab.press(SECOND);
    await tab.pass(8000);
    tab.travelling[1]?.lose();
    await tab.pass(10_000);
    tab.served(2);
    await tab.pass(0);
    assert.equal(tab.hidden(SECOND), "sending");
    tab.instance.oldRelease = false;
    tab.instance.remove(SECOND);
    await tab.pass(22_000);
    tab.served(3);
    await tab.pass(0);
    assert.equal(tab.hidden(SECOND), "gone");
    assert.equal(tab.said.at(-1), "deleted 5");
  });

  it("keeps two deletes a second apart separate", async () => {
    const tab = new DeletingTab();

    tab.press(FIRST);
    await tab.pass(1000);
    tab.press(SECOND);
    tab.keep(FIRST);
    await tab.pass(7999);
    assert.deepEqual([tab.hidden(FIRST), tab.hidden(SECOND)], [undefined, "waiting"]);
    await tab.pass(1);
    tab.served(0);
    await tab.pass(0);
    assert.deepEqual([tab.hidden(FIRST), tab.hidden(SECOND)], [undefined, "gone"]);
    assert.deepEqual(tab.said, ["waiting 4", "waiting 5", "silent 4", "sending 5", "silent 5"]);
  });

  it("reports an ended session only for the sign-in that the tab still shows", async () => {
    const [current, earlier] = [new DeletingTab(), new DeletingTab()];

    await Promise.all(
      [current, earlier].map(async (tab) => {
        tab.press(FIRST);
        await tab.pass(8000);
        tab.instance.signOut();
        if (tab === earlier) tab.signIn = "another";
        tab.served(0);
        await tab.pass(0);
      }),
    );
    assert.equal(current.said.at(-1), "signed-out");
    assert.equal(earlier.said.at(-1), "failed 4");
  });

  it("starts nothing without the sign-in of the session", () => {
    const tab = new DeletingTab();

    tab.signIn = null;
    assert.equal(tab.press(FIRST), false);
    assert.equal(tab.hidden(FIRST), undefined);
    assert.deepEqual(tab.said, ["no-route"]);
  });

  it("shows an Item known to be gone nowhere, and closes the message about it", async () => {
    const tab = new DeletingTab();

    tab.press(FIRST);
    await tab.pass(8000);
    tab.travelling[0]?.lose();
    tab.instance.revision += 1;
    await tab.pass(10_000);
    tab.served(1);
    await tab.pass(0);
    assert.equal(tab.said.at(-1), "changed 4");
    tab.missing(FIRST);
    assert.equal(tab.said.at(-1), "silent 4");
    assert.equal(tab.hidden(FIRST), "gone");
  });
});
