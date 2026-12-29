import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { SETTINGS } from "../web/src/base/access-text.ts";
import { givenElement } from "./given-element.ts";
import { answering } from "./hook-page.ts";
import { openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const { SignOutAllScreen } = await import("./screens-owner.ts");

describe("Sign out of every browser", () => {
  const page = reactPage();

  const shown = (text: string) => page.textContent.includes(text);
  const press = (which: "trigger" | "confirm") =>
    page
      .querySelector(which === "trigger" ? "button" : "fieldset button")
      ?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));

  it("asks first, says when it is not confirmed, and lets it be tried again", async (t) => {
    givenElement(t);

    const finish = vi.fn<() => void>();
    const fail = vi.fn<() => void>();
    const logout = vi.fn<() => Response>(() => new Response(null, { status: 500 }));

    answering(t, logout);

    const { close } = await openOn(
      page,
      createElement(SignOutAllScreen, {
        signOut: { running: false, start: () => ({ finish, fail }) },
      }),
    );
    onTestFinished(close);

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    assert.equal(logout.mock.calls.length, 0);
    press("confirm");
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.deepEqual([fail.mock.calls.length, finish.mock.calls.length], [1, 0]);
    logout.mockImplementation(() => new Response(null, { status: 204 }));
    press("confirm");
    await until(() => finish.mock.calls.length === 1);
    assert.equal(fail.mock.calls.length, 1);
  });
});
