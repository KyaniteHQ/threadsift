import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useSignOut } from "../web/src/use-sign-out.ts";
import { answering, drawnHook } from "./hook-page.ts";
import { drawn, reactPage } from "./react-page.ts";
import { pause, until } from "./until.ts";

const NO_CONTENT = { status: 204 } as const;

describe("the Sign out entry of the menu", () => {
  const page = reactPage();

  it("sends one request however often it is pressed, and says that it is running", async (t) => {
    const logout = mock.fn();
    const answer = Promise.withResolvers<void>();

    answering(t, async () => {
      logout();
      await answer.promise;

      return new Response(null, NO_CONTENT);
    });

    const finish = mock.fn();
    const { form, close } = await drawnHook(page, () => useSignOut(() => finish));

    form().send(0);
    form().send(0);
    await until(() => logout.mock.callCount() === 1);
    await drawn();
    assert.equal(form().busy, true);
    form().send(0);
    await drawn();
    assert.equal(logout.mock.callCount(), 1);
    assert.equal(finish.mock.callCount(), 0);
    answer.resolve();
    await until(() => finish.mock.callCount() === 1);
    assert.equal(logout.mock.callCount(), 1);
    await close();
  });

  it("drops a count that is still on its way when the menu is closed", async (t) => {
    const logout = mock.fn();
    const counted = Promise.withResolvers<void>();

    answering(t, () => {
      logout();

      return new Response(null, NO_CONTENT);
    });
    t.mock.method(navigator.locks, "query", async () => {
      await counted.promise;

      return { held: [], pending: [] };
    });

    const finish = mock.fn();
    const { form, close } = await drawnHook(page, () => useSignOut(() => finish));

    form().send(0);
    await drawn();
    await close();
    counted.resolve();
    await pause(50);
    assert.equal(logout.mock.callCount(), 0);
    assert.equal(finish.mock.callCount(), 0);
  });
});
