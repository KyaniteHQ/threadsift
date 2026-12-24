import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { SETTINGS } from "../web/src/access-text.ts";
import { keepDraft } from "../web/src/note-draft.ts";
import { lossText } from "../web/src/sign-out-ask.ts";
import { component, givenElement } from "./component.ts";
import { answering } from "./hook-page.ts";
import { ITEM, LIBRARY } from "./note-storage.ts";
import { openOn, reactPage } from "./react-page.ts";
import type { SignOutAllScreen as Screen } from "./screens-owner.ts";
import { pause, until } from "./until.ts";

const { createElement } = await import("react");

const { SignOutAllScreen } = await component<{ SignOutAllScreen: typeof Screen }>(
  "../../test/screens-owner.ts",
);

const typed = (item: number) =>
  keepDraft(LIBRARY, item, { body: "A text the owner typed.", revision: 1 }, null);

describe("Sign out of every browser", () => {
  const page = reactPage();

  const shown = (text: string) => page.textContent.includes(text);
  const press = (which: "trigger" | "confirm") =>
    page
      .querySelector(which === "trigger" ? "button" : "fieldset button")
      ?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));

  it("says how many Notes go, and asks again when another one began meanwhile", async (t) => {
    givenElement(t);

    const logout = mock.fn();
    const finish = mock.fn();

    answering(t, () => {
      logout();

      return new Response(null, { status: 204 });
    });
    typed(ITEM);

    const { close } = await openOn(
      page,
      createElement(SignOutAllScreen, {
        signOut: { running: false, start: () => ({ finish, fail: () => {} }) },
      }),
    );

    press("trigger");
    await until(() => shown(`${SETTINGS.signOutAsk} ${lossText(1)}`));
    typed(ITEM + 1);
    press("confirm");
    await until(() => shown(lossText(2)));
    assert.equal(logout.mock.callCount(), 0);
    assert.equal(finish.mock.callCount(), 0);
    press("confirm");
    await until(() => finish.mock.callCount() === 1);
    assert.equal(logout.mock.callCount(), 1);
    await close();
  });

  it("asks nothing more than before when no Note is unsaved", async (t) => {
    givenElement(t);
    answering(t, () => new Response(null, { status: 204 }));

    const { close } = await openOn(
      page,
      createElement(SignOutAllScreen, {
        signOut: { running: false, start: () => ({ finish: () => {}, fail: () => {} }) },
      }),
    );

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    assert.equal(shown("unsaved"), false);
    await close();
  });

  it("sends nothing when the screen is left while the second count is on its way", async (t) => {
    givenElement(t);

    const logout = mock.fn();
    const start = mock.fn(() => ({ finish: () => {}, fail: () => {} }));
    const counted = Promise.withResolvers<void>();
    const query = navigator.locks.query.bind(navigator.locks);
    let counts = 0;

    answering(t, () => {
      logout();

      return new Response(null, { status: 204 });
    });
    t.mock.method(navigator.locks, "query", async () => {
      counts += 1;

      if (counts > 1) await counted.promise;

      return query();
    });

    const { close } = await openOn(
      page,
      createElement(SignOutAllScreen, { signOut: { running: false, start } }),
    );

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    press("confirm");
    await until(() => counts === 2);
    await close();
    counted.resolve();
    await pause(50);
    assert.equal(logout.mock.callCount(), 0);
    assert.equal(start.mock.callCount(), 0);
  });

  it("says it failed, and sends nothing, when a sign-out already runs", async (t) => {
    givenElement(t);

    const logout = mock.fn();

    answering(t, () => {
      logout();

      return new Response(null, { status: 204 });
    });

    const { close } = await openOn(
      page,
      createElement(SignOutAllScreen, { signOut: { running: true, start: () => null } }),
    );

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    press("confirm");
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.equal(logout.mock.callCount(), 0);
    await close();
  });
});
