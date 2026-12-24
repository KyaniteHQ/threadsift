import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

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

interface Owner {
  readonly running: boolean;
  readonly start: () => { readonly fail: () => void } | null;
}

describe("Sign out of every browser, through the session that holds the sign-out", () => {
  const page = reactPage();

  const shown = (text: string) => page.textContent.includes(text);
  const press = (which: "trigger" | "confirm") =>
    page
      .querySelector(which === "trigger" ? "button" : "fieldset button")
      ?.dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));

  async function opened(t: TestContext) {
    givenElement(t);
    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", {
      configurable: true,
      value: () => {},
    });

    const sent = { count: 0, status: 500 };
    const owners: Array<Owner> = [];

    answering(t, (path) => {
      if (path !== "/api/logout/all") return Response.json(SIGNED_IN);

      sent.count += 1;

      return new Response(null, { status: sent.status });
    });

    const { close } = await openOn(
      page,
      createElement(SessionSignOutAllScreen, {
        seen: (owner) => {
          owners.push(owner);
        },
      }),
    );

    t.after(close);

    const owner = () => {
      const latest = owners.at(-1);

      if (latest === undefined) throw new Error("the screen was not drawn");

      return latest;
    };

    return { sent, owner };
  }

  it("sends again after a refused request", async (t) => {
    const { sent } = await opened(t);

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));
    press("confirm");
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.equal(sent.count, 1);
    sent.status = 204;
    press("confirm");
    await until(() => sent.count === 2);
  });

  it("refuses at once, before the count, while another sign-out runs", async (t) => {
    const { sent, owner } = await opened(t);

    assert.ok(owner().start());
    await until(() => owner().running);
    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));

    let counted = 0;

    t.mock.method(navigator.locks, "query", () => {
      counted += 1;

      return Promise.resolve({ held: [], pending: [] });
    });
    press("confirm");
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.equal(counted, 0);
    assert.equal(sent.count, 0);
  });

  it("sends nothing when another sign-out began while the count was on its way", async (t) => {
    const { sent, owner } = await opened(t);

    press("trigger");
    await until(() => shown(SETTINGS.signOutAsk));

    const counting = Promise.withResolvers<void>();
    let counted = 0;

    t.mock.method(navigator.locks, "query", async () => {
      counted += 1;
      await counting.promise;

      return { held: [], pending: [] };
    });
    press("confirm");
    await until(() => counted === 1);
    assert.ok(owner().start());
    counting.resolve();
    await until(() => shown(SETTINGS.signOutAllFailed));
    assert.equal(sent.count, 0);
  });
});
