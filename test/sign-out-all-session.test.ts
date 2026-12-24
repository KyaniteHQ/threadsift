import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SETTINGS } from "../web/src/access-text.ts";
import { component, givenElement } from "./component.ts";
import { answering } from "./hook-page.ts";
import { keptGlobals } from "./kept-globals.ts";
import { openOn, reactPage } from "./react-page.ts";
import type { SessionSignOutAllScreen as Screen } from "./screens-owner.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const { SessionSignOutAllScreen } = await component<{ SessionSignOutAllScreen: typeof Screen }>(
  "../../test/screens-owner.ts",
);

const SIGNED_IN = {
  state: "signed-in",
  database: "one",
  noItems: false,
  spentResetCodeIn: null,
} as const;

describe("Sign out of every browser, through the session that holds the sign-out", () => {
  const page = reactPage();

  const shown = (text: string) => page.textContent.includes(text);
  const press = (which: "trigger" | "confirm") =>
    page
      .querySelector(which === "trigger" ? "button" : "fieldset button")
      ?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));

  it("sends again after a refused request", async (t) => {
    givenElement(t);
    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", {
      configurable: true,
      value: () => {},
    });

    const sent = { count: 0, status: 500 };

    answering(t, (path) => {
      if (path !== "/api/logout/all") return Response.json(SIGNED_IN);

      sent.count += 1;

      return new Response(null, { status: sent.status });
    });

    const { close } = await openOn(page, createElement(SessionSignOutAllScreen));

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    press("confirm");
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.equal(sent.count, 1);
    sent.status = 204;
    press("confirm");
    await until(() => sent.count === 2);
    await close();
  });
});
