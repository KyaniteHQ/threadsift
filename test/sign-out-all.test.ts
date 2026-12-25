import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { SETTINGS } from "../web/src/base/access-text.ts";
import { lossText } from "../web/src/frame/sign-out-ask.ts";
import { keepDraft } from "../web/src/reader/note-draft.ts";
import { component, givenElement } from "./component.ts";
import { answering } from "./hook-page.ts";
import { ITEM, LIBRARY } from "./note-storage.ts";
import { openOn, reactPage } from "./react-page.ts";
import type { SignOutAllScreen as Screen } from "./screens-owner.ts";
import { until } from "./until.ts";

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

    const logout = vi.fn<() => void>();
    const finish = vi.fn<() => void>();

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
    assert.equal(logout.mock.calls.length, 0);
    assert.equal(finish.mock.calls.length, 0);
    press("confirm");
    await until(() => finish.mock.calls.length === 1);
    assert.equal(logout.mock.calls.length, 1);
    await close();
  });
});
